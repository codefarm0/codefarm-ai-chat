package in.codefarm.ai.identity.dto;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

public record RegisterRequest(
        @NotBlank(message = "Enter your email.") @Email(message = "Enter a valid email.") String email,
        @NotNull(message = "Enter a password.") @Size(min = 12, message = "Use at least 12 characters.") String password,
        @NotBlank(message = "Enter your name.") @Size(max = 80, message = "Use a name of up to 80 characters.")
                String displayName) {

    /** Keeps the password out of logs. */
    @Override
    public String toString() {
        return "RegisterRequest[]";
    }
}
