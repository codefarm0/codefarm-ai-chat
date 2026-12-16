package in.codefarm.ai.conversation.dto;

import java.util.List;
import java.util.UUID;

public record ConversationSearchResult(String query, List<Hit> items) {

    public record Hit(ConversationResponse conversation, String snippet, UUID messageId) {}
}
