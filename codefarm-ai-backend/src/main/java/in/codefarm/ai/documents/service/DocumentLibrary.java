package in.codefarm.ai.documents.service;

import in.codefarm.ai.common.ApiException;
import in.codefarm.ai.common.ErrorCode;
import in.codefarm.ai.conversation.ConversationDeleted;
import in.codefarm.ai.documents.AttachedFile;
import in.codefarm.ai.documents.DocumentStatus;
import in.codefarm.ai.documents.Documents;
import in.codefarm.ai.documents.Passage;
import in.codefarm.ai.documents.Scope;
import in.codefarm.ai.documents.entity.DocumentEntity;
import in.codefarm.ai.documents.repository.DocumentRepository;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Service
class DocumentLibrary implements Documents {

    /** Files uploaded for a chat and never sent. */
    static final Duration UNSENT_LIFETIME = Duration.ofHours(24);
    private static final int MAX_ATTACHMENTS = 10;
    private static final Logger log = LoggerFactory.getLogger(DocumentLibrary.class);

    private final DocumentRepository documents;
    private final DocumentService service;
    private final DocumentSearch search;

    DocumentLibrary(DocumentRepository documents, DocumentService service, DocumentSearch search) {
        this.documents = documents;
        this.service = service;
        this.search = search;
    }

    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public List<AttachedFile> attach(UUID userId, UUID conversationId, boolean temporary, List<UUID> documentIds) {
        if (documentIds.size() > MAX_ATTACHMENTS) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "Attach up to 10 files.");
        }
        List<AttachedFile> files = new ArrayList<>();
        for (UUID id : new LinkedHashSet<>(documentIds)) {
            DocumentEntity file = documents.findForUpdate(userId, id)
                    .filter(d -> d.forChat() && (d.conversationId() == null || d.conversationId().equals(conversationId)))
                    .orElseThrow(() -> new ApiException(
                            ErrorCode.VALIDATION_FAILED, "An attached file is no longer available. Remove it and attach it again."));
            if (file.status() != DocumentStatus.READY) {
                throw new ApiException(ErrorCode.ATTACHMENT_NOT_READY, file.fileName() + " isn't ready yet.");
            }
            documents.attach(id, conversationId, temporary);
            files.add(new AttachedFile(id, file.fileName(), file.mimeType(), file.sizeBytes()));
        }
        return files;
    }

    @Override
    public boolean hasReadyFiles(UUID userId, Scope scope) {
        return documents.hasReady(userId, scope);
    }

    @Override
    public List<Passage> retrieve(UUID userId, String question, Scope scope, List<UUID> onlyDocuments, int limit) {
        return search.retrieve(userId, question, scope, onlyDocuments, limit);
    }

    /** In the transaction that deletes the chat, which publishes this just before. */
    @EventListener
    void deleteFilesOf(ConversationDeleted event) {
        service.deleteFilesOf(event.userId(), event.conversationId());
    }

    /** Also right after a start, for a server that isn't always on. */
    @Scheduled(fixedDelayString = "10m")
    void deleteUnsent() {
        int deleted = service.deleteUnsentBefore(Instant.now().minus(UNSENT_LIFETIME));
        if (deleted > 0) {
            log.info("Deleted {} files that were never sent", deleted);
        }
    }

    @Override
    public String saveNote(UUID userId, String title, String content) {
        String name = title.replaceAll("[\\p{Cntrl}/\\\\]", " ").replaceAll("\\s+", " ").strip();
        if (name.isEmpty() || name.equals(".") || name.equals("..")) {
            name = "Note";
        }
        byte[] bytes = ("# " + title.strip() + "\n\n" + content.strip() + "\n").getBytes(java.nio.charset.StandardCharsets.UTF_8);
        for (int n = 1; ; n++) {
            String path = "notes/" + name + (n == 1 ? "" : " (" + n + ")") + ".md";
            try {
                return service.upload(userId, "note.md", path, bytes, null, false).fileName();
            } catch (in.codefarm.ai.common.ApiException e) {
                if (e.code() != in.codefarm.ai.common.ErrorCode.CONFLICT || n == 20) {
                    throw e;
                }
            }
        }
    }
}
