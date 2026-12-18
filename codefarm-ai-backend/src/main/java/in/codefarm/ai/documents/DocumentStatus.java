package in.codefarm.ai.documents;

import com.fasterxml.jackson.annotation.JsonProperty;

public enum DocumentStatus {
    @JsonProperty("processing") PROCESSING,
    @JsonProperty("ready") READY,
    @JsonProperty("failed") FAILED
}
