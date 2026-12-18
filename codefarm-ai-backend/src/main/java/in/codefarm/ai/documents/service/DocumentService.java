package in.codefarm.ai.documents.service;

import in.codefarm.ai.common.ApiException;
import in.codefarm.ai.common.ErrorCode;
import in.codefarm.ai.documents.DocumentStatus;
import in.codefarm.ai.documents.dto.DocumentResponse;
import in.codefarm.ai.documents.entity.DocumentEntity;
import in.codefarm.ai.documents.repository.DocumentRepository;
import in.codefarm.ai.jobs.JobQueue;
import in.codefarm.ai.storage.ObjectStorage;
import java.util.List;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionOperations;

@Service
public class DocumentService {

    private static final Logger log = LoggerFactory.getLogger(DocumentService.class);
    private static final int MAX_NAME_LENGTH = 255;

    private final DocumentRepository documents;
    private final ObjectStorage storage;
    private final JobQueue jobs;
    private final TransactionOperations transaction;

    DocumentService(DocumentRepository documents, ObjectStorage storage, JobQueue jobs, TransactionOperations transaction) {
        this.documents = documents;
        this.storage = storage;
        this.jobs = jobs;
        this.transaction = transaction;
    }

    public List<DocumentResponse> list(UUID userId) {
        return documents.findAll(userId).stream().map(DocumentService::toResponse).toList();
    }

    public DocumentResponse get(UUID userId, UUID id) {
        return documents.find(userId, id).map(DocumentService::toResponse).orElseThrow(DocumentService::notFound);
    }

    /** Stores the original first, so that a saved document always has one. */
    public DocumentResponse upload(UUID userId, String originalName, byte[] content) {
        String fileName = cleanName(originalName);
        if (content.length == 0) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "This file is empty.");
        }
        FileType type = FileType.of(fileName, content).orElseThrow(() ->
                new ApiException(ErrorCode.UNSUPPORTED_FILE_TYPE, "Use a PDF, Markdown or text file."));
        if (documents.nameExists(userId, fileName)) {
            throw nameTaken();
        }
        UUID id = UUID.randomUUID();
        // Without the file's name, because names are private and may contain anything.
        String key = userId + "/" + id;
        storage.put(key, content, type.mimeType);
        try {
            return toResponse(transaction.execute(tx -> {
                DocumentEntity document = documents.insert(id, userId, fileName, type.mimeType, content.length, key);
                IngestJob.enqueue(jobs, document);
                return document;
            }));
        } catch (RuntimeException e) {
            deleteUnused(key);
            throw e instanceof DuplicateKeyException ? nameTaken() : e;
        }
    }

    /** The original goes in a job, so that a storage that is down can't keep the file in the list. */
    @Transactional
    public void delete(UUID userId, UUID id) {
        String key = documents.delete(userId, id).orElseThrow(DocumentService::notFound);
        DeleteFileJob.enqueue(jobs, key);
    }

    @Transactional
    public DocumentResponse reprocess(UUID userId, UUID id) {
        documents.find(userId, id).orElseThrow(DocumentService::notFound);
        DocumentEntity document = documents.restart(userId, id).orElseThrow(() ->
                new ApiException(ErrorCode.CONFLICT, "This file is being processed already."));
        IngestJob.enqueue(jobs, document);
        return toResponse(document);
    }

    private void deleteUnused(String key) {
        try {
            storage.delete(key);
        } catch (RuntimeException e) {
            log.warn("Could not delete the unused file {}", key, e);
        }
    }

    /** Some browsers send a path. */
    private static String cleanName(String name) {
        String clean = name == null ? "" : name.substring(Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\')) + 1)
                .replaceAll("\\p{Cntrl}", "").strip();
        if (clean.isEmpty() || clean.length() > MAX_NAME_LENGTH) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "The file needs a name of up to 255 characters.");
        }
        return clean;
    }

    private static ApiException nameTaken() {
        return new ApiException(ErrorCode.CONFLICT, "A file with this name is already here. Delete it first to replace it.");
    }

    private static ApiException notFound() {
        return new ApiException(ErrorCode.NOT_FOUND, "This file doesn't exist.");
    }

    private static DocumentResponse toResponse(DocumentEntity d) {
        return new DocumentResponse(d.id(), "library", null, null, d.fileName(), d.mimeType(), d.sizeBytes(), d.status(), d.stage(),
                d.status() == DocumentStatus.PROCESSING ? progress(d) : null,
                d.pageCount(), d.status() == DocumentStatus.READY ? d.chunksTotal() : null, d.errorCode(), d.errorDetail(),
                d.createdAt(), d.updatedAt());
    }

    /** Embedding takes most of the time. */
    private static DocumentResponse.Progress progress(DocumentEntity d) {
        return switch (d.stage()) {
            case QUEUED -> new DocumentResponse.Progress(0, null, null);
            case EXTRACTING -> new DocumentResponse.Progress(5, null, null);
            case CHUNKING -> new DocumentResponse.Progress(15, null, null);
            case EMBEDDING -> new DocumentResponse.Progress(
                    Math.min(99, 20 + 80 * d.chunksDone() / d.chunksTotal()), d.chunksDone(), d.chunksTotal());
        };
    }
}
