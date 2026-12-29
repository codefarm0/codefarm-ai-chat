package in.codefarm.ai.assistant.entity;

import in.codefarm.ai.assistant.GenerationStatus;
import in.codefarm.ai.assistant.Truncation;
import in.codefarm.ai.common.ErrorCode;
import in.codefarm.ai.llm.FinishReason;
import java.time.Instant;
import java.util.UUID;

/** @param manifest the context manifest as JSON. Null until the answer started, and for old answers. */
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
        String promptVersion,
        String manifest,
        UUID assistantId,
        Instant queuedAt,
        Instant startedAt,
        Instant firstTokenAt,
        Instant completedAt) {}
