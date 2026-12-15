package in.codefarm.ai.assistant.dto;

import in.codefarm.ai.assistant.GenerationStatus;
import in.codefarm.ai.common.ErrorCode;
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
        Usage usage,
        Instant queuedAt,
        Instant startedAt,
        Instant firstTokenAt,
        Instant completedAt) {}
