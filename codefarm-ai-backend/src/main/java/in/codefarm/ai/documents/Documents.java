package in.codefarm.ai.documents;

import java.util.List;
import java.util.UUID;

/** What other modules may do with a user's files. */
public interface Documents {

    /**
     * Gives files uploaded for a chat to this one. Call inside the transaction that saves the
     * message, so that a refused send attaches nothing.
     *
     * @throws in.codefarm.ai.common.ApiException {@code VALIDATION_FAILED} for a file that doesn't exist,
     *     wasn't uploaded for a chat or belongs to another one, and {@code ATTACHMENT_NOT_READY}
     */
    List<AttachedFile> attach(UUID userId, UUID conversationId, boolean temporary, List<UUID> documentIds);

    /** Whether any file in the scope is ready, so that a chat without files doesn't wait for a search. */
    boolean hasReadyFiles(UUID userId, Scope scope);

    /**
     * The passages that fit a question best, by meaning and by words.
     *
     * @param onlyDocuments search only these, or null for the whole scope
     */
    List<Passage> retrieve(UUID userId, String question, Scope scope, List<UUID> onlyDocuments, int limit);

    /**
     * Saves a Markdown note in the user's library, as {@code notes/<title>.md}. A name that is
     * taken gets a number. Returns the file's name.
     */
    String saveNote(UUID userId, String title, String content);
}
