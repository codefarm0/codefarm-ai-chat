package in.codefarm.ai.conversation;

import java.util.UUID;

/**
 * Published inside the transaction, just before the chat is deleted.
 *
 * @param activeGenerationId the answer that was being written, or null
 */
public record ConversationDeleted(UUID userId, UUID conversationId, UUID activeGenerationId) {}
