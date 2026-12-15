package in.codefarm.ai.assistant;

import com.fasterxml.jackson.annotation.JsonProperty;

public enum GenerationStatus {
    @JsonProperty("queued") QUEUED,
    @JsonProperty("running") RUNNING,
    @JsonProperty("awaiting_approval") AWAITING_APPROVAL,
    @JsonProperty("completed") COMPLETED,
    @JsonProperty("failed") FAILED,
    @JsonProperty("cancelled") CANCELLED,
    @JsonProperty("interrupted") INTERRUPTED
}
