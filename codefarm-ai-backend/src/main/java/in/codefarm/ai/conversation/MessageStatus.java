package in.codefarm.ai.conversation;

import com.fasterxml.jackson.annotation.JsonProperty;

public enum MessageStatus {
    @JsonProperty("pending") PENDING,
    @JsonProperty("streaming") STREAMING,
    @JsonProperty("complete") COMPLETE,
    @JsonProperty("failed") FAILED,
    @JsonProperty("cancelled") CANCELLED,
    @JsonProperty("interrupted") INTERRUPTED;

    /** While an answer is being written, its chat accepts no new message. */
    public boolean isActive() {
        return this == PENDING || this == STREAMING;
    }
}
