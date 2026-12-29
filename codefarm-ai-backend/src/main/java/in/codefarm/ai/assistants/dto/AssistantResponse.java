package in.codefarm.ai.assistants.dto;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public record AssistantResponse(
        UUID id,
        String name,
        String description,
        String instructions,
        String defaultModelId,
        List<String> allowedTools,
        boolean builtIn,
        Instant createdAt,
        Instant updatedAt) {}
