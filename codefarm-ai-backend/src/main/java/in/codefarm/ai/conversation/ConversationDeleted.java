package in.codefarm.ai.conversation;

import java.util.UUID;

/** @param activeGenerationId the answer that was being written, or null */
public record ConversationDeleted(UUID conversationId, UUID activeGenerationId) {}
