package in.codefarm.ai.assistant.dto;

import in.codefarm.ai.assistant.GenerationStatus;
import in.codefarm.ai.assistant.Truncation;
import in.codefarm.ai.common.ErrorCode;
import in.codefarm.ai.context.ContextManifest;
import in.codefarm.ai.llm.FinishReason;
import java.time.Instant;
import java.util.UUID;

public record GenerationResponse(
        UUID id,
        UUID conversationId,
        UUID assistantMessageId,
        String modelId,
        GenerationStatus status,
        FinishReason finishReason,
        ErrorCode errorCode,
        String errorDetail,
        ContextManifest contextManifest,
        String promptVersion,
        UUID assistantId,
        Options options,
        Truncation truncation,
        Usage usage,
        Instant queuedAt,
        Instant startedAt,
        Instant firstTokenAt,
        Instant completedAt) {

    /** Sent to the model runtime with the request. */
    public record Options(String runtimeModel, int numCtx, String keepAlive) {}
}
