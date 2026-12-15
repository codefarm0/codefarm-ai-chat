package in.codefarm.ai.assistant.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.UUID;

public record SendMessageRequest(
        @NotNull(message = "clientMessageId is missing.") UUID clientMessageId,
        @NotBlank(message = "Message is empty.") @Size(max = 100_000, message = "Use up to 100,000 characters.") String text,
        UUID parentMessageId,
        @Size(max = 0, message = "Files can't be attached yet.") List<UUID> attachmentIds,
        String modelId) {}
