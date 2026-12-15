package in.codefarm.ai.identity.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;

public record LoginRequest(
        @NotBlank(message = "Enter your email.") String email,
        @NotEmpty(message = "Enter your password.") String password,
        Boolean rememberMe) {

    public LoginRequest {
        rememberMe = rememberMe == null || rememberMe;
    }

    /** Keeps the password out of logs. */
    @Override
    public String toString() {
        return "LoginRequest[]";
    }
}
