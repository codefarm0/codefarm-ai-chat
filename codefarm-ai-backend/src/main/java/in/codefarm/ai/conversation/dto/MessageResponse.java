package in.codefarm.ai.conversation.dto;

import in.codefarm.ai.conversation.ContentPart;
import in.codefarm.ai.conversation.MessageRole;
import in.codefarm.ai.conversation.MessageStatus;
import in.codefarm.ai.conversation.Rating;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

public record MessageResponse(
        UUID id,
        UUID conversationId,
        UUID parentMessageId,
        MessageRole role,
        List<ContentPart> content,
        MessageStatus status,
        String modelId,
        UUID generationId,
        Rating feedback,
        Siblings siblings,
        Instant createdAt) {

    public record Siblings(List<UUID> ids, int index) {}
}
