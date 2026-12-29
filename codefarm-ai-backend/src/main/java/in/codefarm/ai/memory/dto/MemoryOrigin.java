package in.codefarm.ai.memory.dto;

import com.fasterxml.jackson.annotation.JsonProperty;

public enum MemoryOrigin {
    @JsonProperty("explicit") EXPLICIT,
    @JsonProperty("extracted") EXTRACTED
}
