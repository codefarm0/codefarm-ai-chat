package in.codefarm.ai.conversation.entity;

import in.codefarm.ai.conversation.ContentPart;
import in.codefarm.ai.conversation.MessageRole;
import in.codefarm.ai.conversation.MessageStatus;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

public record MessageEntity(
        UUID id,
        UUID conversationId,
        UUID parentMessageId,
        UUID clientMessageId,
        MessageRole role,
        List<ContentPart> content,
        MessageStatus status,
        String modelId,
        UUID generationId,
        Instant createdAt) {}
