package in.codefarm.ai.health.dto;

import com.fasterxml.jackson.annotation.JsonProperty;

public enum ComponentStatus {
    @JsonProperty("up") UP,
    @JsonProperty("down") DOWN
}
