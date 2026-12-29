package in.codefarm.ai.conversation.dto;

import com.fasterxml.jackson.annotation.JsonProperty;
import java.time.Instant;
import java.util.UUID;

public record ConversationResponse(
        UUID id,
        String title,
        TitleSource titleSource,
        ConversationStatus status,
        boolean isTemporary,
        UUID projectId,
        UUID assistantId,
        String defaultModelId,
        String preview,
        UUID activeLeafMessageId,
        UUID activeGenerationId,
        Instant createdAt,
        Instant updatedAt) {

    public enum TitleSource {
        @JsonProperty("default") DEFAULT,
        @JsonProperty("generated") GENERATED,
        @JsonProperty("user") USER
    }
}
