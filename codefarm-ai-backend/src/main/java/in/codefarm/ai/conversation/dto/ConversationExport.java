package in.codefarm.ai.conversation.dto;

import java.time.Instant;
import java.util.List;

public record ConversationExport(int version, Instant exportedAt, ConversationResponse conversation, List<MessageResponse> messages) {}
