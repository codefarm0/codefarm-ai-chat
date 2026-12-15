package in.codefarm.ai.health.dto;

import com.fasterxml.jackson.annotation.JsonProperty;

public record HealthResponse(Status status, Components components) {

    public enum Status {
        @JsonProperty("up") UP,
        /** Saved chats work, but nothing can be generated. */
        @JsonProperty("degraded") DEGRADED,
        @JsonProperty("down") DOWN
    }

    public record Components(ComponentHealth database, ComponentHealth ollama) {}

    public static HealthResponse of(ComponentHealth database, ComponentHealth ollama) {
        Status status = !database.isUp() ? Status.DOWN : ollama.isUp() ? Status.UP : Status.DEGRADED;
        return new HealthResponse(status, new Components(database, ollama));
    }
}
