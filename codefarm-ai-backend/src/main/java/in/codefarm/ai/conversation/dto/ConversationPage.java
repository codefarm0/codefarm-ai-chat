package in.codefarm.ai.conversation.dto;

import java.util.List;

public record ConversationPage(List<ConversationResponse> items, String nextCursor) {}
