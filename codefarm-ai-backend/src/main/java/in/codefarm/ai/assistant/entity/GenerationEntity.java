package in.codefarm.ai.assistant.entity;

import in.codefarm.ai.assistant.GenerationStatus;
import in.codefarm.ai.assistant.Truncation;
import in.codefarm.ai.common.ErrorCode;
import in.codefarm.ai.llm.FinishReason;
import java.time.Instant;
import java.util.UUID;

public record GenerationEntity(
        UUID id,
        UUID userId,
        UUID conversationId,
        UUID assistantMessageId,
        String modelId,
        GenerationStatus status,
        FinishReason finishReason,
        ErrorCode errorCode,
        String errorDetail,
        Integer promptTokens,
        Integer completionTokens,
        Integer estimatedPromptTokens,
        String runtimeModel,
        Integer numCtx,
        String keepAlive,
        Truncation truncation,
        Instant queuedAt,
        Instant startedAt,
        Instant firstTokenAt,
        Instant completedAt) {}
