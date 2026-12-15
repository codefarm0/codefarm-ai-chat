package in.codefarm.ai.assistant.dto;

import java.util.UUID;

public record SendMessageAccepted(UUID userMessageId, UUID assistantMessageId, UUID generationId) {}
