package in.codefarm.ai.conversation.dto;

import java.util.List;
import java.util.UUID;

public record MessageThreadResponse(UUID conversationId, UUID activeLeafMessageId, List<MessageResponse> messages) {}
