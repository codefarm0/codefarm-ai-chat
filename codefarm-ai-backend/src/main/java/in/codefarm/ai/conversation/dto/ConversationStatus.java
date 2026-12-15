package in.codefarm.ai.conversation.dto;

import com.fasterxml.jackson.annotation.JsonProperty;

public enum ConversationStatus {
    @JsonProperty("active") ACTIVE,
    @JsonProperty("archived") ARCHIVED
}
