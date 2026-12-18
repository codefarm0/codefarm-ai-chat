package in.codefarm.ai.documents.service;

import in.codefarm.ai.common.ApiException;
import in.codefarm.ai.documents.DocumentErrorCode;
import in.codefarm.ai.documents.DocumentStage;
import in.codefarm.ai.documents.entity.ChunkEntity;
import in.codefarm.ai.documents.entity.DocumentEntity;
import in.codefarm.ai.documents.repository.ChunkRepository;
import in.codefarm.ai.documents.repository.DocumentRepository;
import in.codefarm.ai.jobs.JobHandler;
import in.codefarm.ai.jobs.JobPostponedException;
import in.codefarm.ai.jobs.JobQueue;
import in.codefarm.ai.llm.EmbeddingGateway;
import in.codefarm.ai.storage.ObjectStorage;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionOperations;

/** Reads a file, splits it into chunks and embeds them. Every step is saved, so it can go on after a crash. */
@Component
class IngestJob implements JobHandler {

    private static final String TYPE = "ingest_document";
    private static final int BATCH = 16;
    /** Then other jobs get their turn, so that a long book doesn't hold up the title of a chat. */
    private static final Duration TURN = Duration.ofSeconds(10);
    private static final Logger log = LoggerFactory.getLogger(IngestJob.class);

    private final DocumentRepository documents;
    private final ChunkRepository chunks;
    private final ObjectStorage storage;
    private final EmbeddingGateway embeddings;
    private final TransactionOperations transaction;

    IngestJob(
            DocumentRepository documents,
            ChunkRepository chunks,
            ObjectStorage storage,
            EmbeddingGateway embeddings,
            TransactionOperations transaction) {
        this.documents = documents;
        this.chunks = chunks;
        this.storage = storage;
        this.embeddings = embeddings;
        this.transaction = transaction;
    }

    static void enqueue(JobQueue jobs, DocumentEntity document) {
        String run = document.runId().toString();
        jobs.enqueue(TYPE, Map.of("documentId", document.id().toString(), "runId", run), run);
    }

    @Override
    public String type() {
        return TYPE;
    }

    @Override
    public void run(Map<String, String> payload) {
        UUID id = UUID.fromString(payload.get("documentId"));
        UUID runId = UUID.fromString(payload.get("runId"));
        // Deleted, or started again.
        DocumentEntity document = documents.findRun(id, runId).orElse(null);
        if (document == null) {
            return;
        }
        // The user sees what is wrong, and decides when to try again.
        try {
            if (document.stage() != DocumentStage.EMBEDDING && !split(document)) {
                return;
            }
        } catch (UnreadableFileException e) {
            log.warn("Document {} can't be read: {}", id, e.getMessage(), e.getCause());
            documents.markFailed(id, runId, e.code(), e.getMessage());
            return;
        }
        boolean finished;
        try {
            finished = embed(document);
        } catch (ApiException e) {
            log.warn("Document {} can't be embedded: {}", id, e.getMessage(), e.getCause());
            documents.markFailed(id, runId, DocumentErrorCode.EMBEDDING_UNAVAILABLE, e.getMessage());
            return;
        }
        if (!finished) {
            throw new JobPostponedException("There is more to embed", Duration.ZERO);
        }
    }

    @Override
    public void giveUp(Map<String, String> payload) {
        documents.markFailed(UUID.fromString(payload.get("documentId")), UUID.fromString(payload.get("runId")),
                DocumentErrorCode.EXTRACTION_FAILED, "This file couldn't be processed. You can try again.");
    }

    /** Returns false if the document was deleted or started again in the meantime. */
    private boolean split(DocumentEntity document) {
        UUID id = document.id();
        UUID runId = document.runId();
        documents.setStage(id, runId, DocumentStage.EXTRACTING);
        byte[] content = storage.get(document.storageKey());
        ExtractedText text = TextExtractor.extract(FileType.ofMimeType(document.mimeType()), content);
        documents.setStage(id, runId, DocumentStage.CHUNKING);
        List<ChunkRepository.NewChunk> split = Chunker.split(text.blocks());
        if (split.isEmpty()) {
            throw new UnreadableFileException(DocumentErrorCode.NO_TEXT_FOUND, "No text found. It may be a scanned image.", null);
        }
        return Boolean.TRUE.equals(transaction.execute(tx -> {
            if (!documents.startEmbedding(id, runId, text.pageCount(), split.size())) {
                return false;
            }
            chunks.replaceAll(document.userId(), id, split);
            return true;
        }));
    }

    /** Returns false if time ran out. */
    private boolean embed(DocumentEntity document) {
        long end = System.nanoTime() + TURN.toNanos();
        while (System.nanoTime() < end) {
            List<ChunkEntity> batch = chunks.findWithoutEmbedding(document.id(), BATCH);
            if (batch.isEmpty()) {
                documents.markReady(document.id(), document.runId());
                return true;
            }
            List<float[]> vectors = embeddings.embedPassages(batch.stream().map(IngestJob::withHeading).toList());
            boolean current = Boolean.TRUE.equals(transaction.execute(tx -> {
                // First, because it locks the document: its chunks can't be deleted in between.
                if (!documents.addDone(document.id(), document.runId(), batch.size())) {
                    return false;
                }
                chunks.saveEmbeddings(embeddings.model(), batch, vectors);
                return true;
            }));
            if (!current) {
                return true;
            }
        }
        return false;
    }

    /** "It is 8090" means little without the heading "Setup > Ports". */
    private static String withHeading(ChunkEntity chunk) {
        return chunk.heading() == null ? chunk.content() : chunk.heading() + "\n" + chunk.content();
    }
}
