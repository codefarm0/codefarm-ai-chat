package in.codefarm.ai.identity.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record UpdateUserRequest(
        @NotBlank(message = "Enter your name.") @Size(max = 80, message = "Use a name of up to 80 characters.") String displayName) {}
