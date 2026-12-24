package in.codefarm.ai.assistant.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonProperty;
import com.fasterxml.jackson.annotation.JsonUnwrapped;
import in.codefarm.ai.common.ErrorCode;
import in.codefarm.ai.conversation.ContentPart;
import in.codefarm.ai.llm.FinishReason;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import tools.jackson.databind.JsonNode;

/** The {@code data} of each event, as listed under SseEventPayloads in openapi.yaml. */
public sealed interface EventPayload {

    /** The version of the event format, sent with every event. */
    @JsonProperty("v")
    default int version() {
        return 1;
    }

    record Queued(UUID generationId, int position) implements EventPayload {}

    record Started(UUID generationId, String modelId, int contextWindow, int estimatedPromptTokens) implements EventPayload {}

    record TextDelta(String text) implements EventPayload {}

    @JsonInclude(JsonInclude.Include.NON_NULL)
    record Citation(int marker, String sourceType, String sourceId, String title, String locator, String url, String snippet)
            implements EventPayload {}

    record ToolCallRequested(UUID executionId, String name, JsonNode arguments) implements EventPayload {}

    record ToolApprovalRequired(UUID executionId, String name, JsonNode arguments, String reason, Instant expiresAt)
            implements EventPayload {}

    /** @param arguments only when the user changed them */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    record ToolCallStarted(UUID executionId, String name, JsonNode arguments) implements EventPayload {}

    @JsonInclude(JsonInclude.Include.NON_NULL)
    record ToolCallCompleted(UUID executionId, String name, String status, int durationMs, String summary, List<ContentPart.ToolResult> results)
            implements EventPayload {}

    record UsageReported(@JsonUnwrapped Usage usage) implements EventPayload {}

    record Completed(UUID generationId, FinishReason finishReason) implements EventPayload {}

    record Failed(UUID generationId, ErrorCode code, String message, boolean retryable) implements EventPayload {}

    record Cancelled(UUID generationId) implements EventPayload {}
}
