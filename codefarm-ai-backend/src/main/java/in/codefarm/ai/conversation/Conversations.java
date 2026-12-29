package in.codefarm.ai.conversation;

import java.util.List;
import java.util.Optional;
import java.util.Collection;
import java.util.Map;
import java.util.UUID;

/** What the assistant module may do with a chat. */
public interface Conversations {

    /**
     * Finds the user's chat and locks it until the transaction ends, so that two sends can't both
     * see it as free. Throws {@code NOT_FOUND} for a chat that doesn't exist or isn't theirs.
     */
    OpenConversation lock(UUID userId, UUID conversationId);

    /** Locks the chat that holds this message. Throws {@code NOT_FOUND} like {@link #lock}. */
    OpenConversation lockByMessage(UUID userId, UUID messageId);

    /** The result of an earlier send with the same client id. */
    Optional<Turn> findTurn(UUID conversationId, UUID clientMessageId);

    /** Adds a user message and the empty answer below it, and makes that answer the active leaf. */
    Turn addTurn(OpenConversation conversation, NewTurn turn);

    /**
     * Adds another version of a user's message, with an empty answer below it, and makes that answer
     * the active leaf. Ignores the parent in {@code turn}. Throws {@code VALIDATION_FAILED} if the
     * message isn't the user's own.
     */
    Turn addTurnBeside(OpenConversation conversation, UUID questionId, NewTurn turn);

    /**
     * Adds an empty answer next to an existing one, and makes it the active leaf. Throws
     * {@code VALIDATION_FAILED} if the message isn't an answer.
     */
    Turn addAnswerBeside(OpenConversation conversation, UUID answerId, String modelId, UUID generationId);

    /** The model that wrote an answer. Empty for a user's message. */
    Optional<String> modelOf(UUID messageId);

    /** From the first message down to this one. */
    List<HistoryMessage> history(UUID messageId);

    /** The branch the user is looking at. Empty if the chat is empty or gone. */
    Optional<ActiveBranch> activeBranch(UUID conversationId);

    void updateAnswer(UUID messageId, List<ContentPart> content, MessageStatus status);

    /** Changes only the status, and keeps whatever was saved of the answer. */
    void endAnswer(UUID messageId, MessageStatus status);

    /** What a title can be made from. Empty if the chat has a title, is temporary, or is gone. */
    Optional<Untitled> findUntitled(UUID conversationId);

    /** Does nothing if the user has chosen a title in the meantime. */
    void setGeneratedTitle(UUID conversationId, String title);

    /** @param modelId the model that answered last, so it is probably still in memory */
    record Untitled(String question, String answer, String modelId) {}

    /** True for a temporary chat, and for one that is gone: neither may create memories. */
    boolean isTemporary(UUID conversationId);

    /** The titles of the user's chats among these. Chats that are gone or not theirs are left out. */
    Map<UUID, String> titles(UUID userId, Collection<UUID> conversationIds);

    /** The project a chat is in. Empty if it is in none, or gone. */
    Optional<UUID> projectOf(UUID conversationId);

    /**
     * @param answering true while an answer is being written
     * @param projectId null if the chat isn't in a project
     * @param assistantId who answers next, or null for the general assistant
     */
    record OpenConversation(
            UUID id, String defaultModelId, UUID activeLeafMessageId, boolean answering, boolean temporary, UUID projectId,
            UUID assistantId) {}

    /**
     * @param parentMessageId null to continue from the active leaf
     * @param attachments the files sent with it, already checked. Ignored for an edit, which keeps the original's.
     */
    record NewTurn(
            UUID clientMessageId, UUID parentMessageId, String text, List<ContentPart.Attachment> attachments, String modelId, UUID generationId) {}

    record Turn(UUID userMessageId, UUID assistantMessageId, UUID generationId) {}

    /**
     * @param text without the reasoning. Empty if the answer failed before its first word.
     * @param attachmentIds the files sent with a user's message
     */
    record HistoryMessage(UUID id, UUID conversationId, MessageRole role, String text, List<UUID> attachmentIds) {}

    /** @param modelId the model that answered last */
    record ActiveBranch(String modelId, List<HistoryMessage> messages) {}
}
