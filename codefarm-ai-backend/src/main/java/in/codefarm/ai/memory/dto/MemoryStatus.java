package in.codefarm.ai.memory.dto;

import com.fasterxml.jackson.annotation.JsonProperty;

public enum MemoryStatus {
    /** A suggestion, never used until the user accepts it. */
    @JsonProperty("candidate") CANDIDATE,
    @JsonProperty("active") ACTIVE,
    /** Paused by the user. */
    @JsonProperty("disabled") DISABLED
}
