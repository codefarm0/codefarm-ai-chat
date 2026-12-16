package in.codefarm.ai.assistant.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.UUID;

public record EditMessageRequest(
        @NotNull(message = "clientMessageId is missing.") UUID clientMessageId,
        @NotBlank(message = "Message is empty.") @Size(max = 100_000, message = "Use up to 100,000 characters.") String text,
        String modelId) {}
