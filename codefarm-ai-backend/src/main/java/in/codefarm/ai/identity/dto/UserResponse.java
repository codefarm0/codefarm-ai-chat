package in.codefarm.ai.identity.dto;

import com.fasterxml.jackson.annotation.JsonProperty;
import java.util.UUID;

public record UserResponse(UUID id, String email, String displayName, Role role) {

    public enum Role {
        @JsonProperty("user") USER,
        @JsonProperty("admin") ADMIN
    }
}
