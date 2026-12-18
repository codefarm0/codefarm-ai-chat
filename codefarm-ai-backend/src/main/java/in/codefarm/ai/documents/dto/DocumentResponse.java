package in.codefarm.ai.documents.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import in.codefarm.ai.documents.DocumentErrorCode;
import in.codefarm.ai.documents.DocumentStage;
import in.codefarm.ai.documents.DocumentStatus;
import java.time.Instant;
import java.util.UUID;

public record DocumentResponse(
        UUID id,
        String scope,
        UUID projectId,
        UUID conversationId,
        String fileName,
        String mimeType,
        long sizeBytes,
        DocumentStatus status,
        DocumentStage stage,
        Progress progress,
        Integer pageCount,
        Integer chunkCount,
        DocumentErrorCode errorCode,
        String errorDetail,
        Instant createdAt,
        Instant updatedAt) {

    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Progress(int percent, Integer chunksDone, Integer chunksTotal) {}
}
