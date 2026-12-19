package in.codefarm.ai.documents.entity;

import in.codefarm.ai.documents.DocumentErrorCode;
import in.codefarm.ai.documents.DocumentStage;
import in.codefarm.ai.documents.DocumentStatus;
import java.time.Instant;
import java.util.UUID;

/**
 * @param runId changes with every attempt to process the file
 * @param chunksTotal null until the text has been split
 * @param forChat uploaded to be sent with a message; then {@code conversationId} is null until it is
 * @param projectId the project it serves, or null
 * @param inTemporary sent in a temporary chat, so it isn't listed
 */
public record DocumentEntity(
        UUID id,
        UUID userId,
        String fileName,
        String mimeType,
        long sizeBytes,
        String storageKey,
        DocumentStatus status,
        DocumentStage stage,
        UUID runId,
        Integer pageCount,
        Integer chunksTotal,
        int chunksDone,
        DocumentErrorCode errorCode,
        String errorDetail,
        boolean forChat,
        UUID projectId,
        UUID conversationId,
        boolean inTemporary,
        Instant createdAt,
        Instant updatedAt) {}
