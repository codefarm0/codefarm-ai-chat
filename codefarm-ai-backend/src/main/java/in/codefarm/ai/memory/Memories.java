package in.codefarm.ai.memory;

import java.util.List;
import java.util.UUID;

/** What other modules may do with memories. */
public interface Memories {

    /** The name of the card that shows a memory being saved. It isn't a tool the model can call. */
    String SAVE_MEMORY = "save_memory";

    /**
     * The user's active memories that fit this request, best first. Empty if memory is switched off.
     * Never throws: without the embedding model, memories are found by their words.
     *
     * @param available how many active memories there are, to show what was left out
     */
    Recall relevant(UUID userId, String request, int limit);

    record Recall(List<String> memories, int available) {
        public static final Recall NONE = new Recall(List.of(), 0);
    }

    /** Saves what the user asked to remember in a chat, as an active memory. */
    Saved remember(UUID userId, UUID conversationId, UUID messageId, String content);

    enum Saved {
        SAVED,
        /** Memory is switched off. */
        OFF,
        /** Temporary chats never create memories. */
        TEMPORARY,
        /** It looks like a password or key, which is never stored. */
        SECRET
    }

    /**
     * Called with each finished answer. May queue a job that suggests memories from the user's
     * message, in the caller's transaction. Never the answer's text: it may repeat a web page.
     */
    void answered(UUID userId, UUID conversationId, UUID questionId, UUID answerId, String question);

    /** What the assistant says after a request to remember. The same texts as the mock's. */
    static String reply(Saved saved) {
        return switch (saved) {
            case SAVED -> "Got it, I'll remember that. You can change or delete it under **Settings → Personalisation**.";
            case OFF -> "I can't save that, because memory is turned off. You can turn it on under **Settings → Personalisation**.";
            case TEMPORARY -> "I can't save that here, because temporary chats never create memories. Ask me again in a normal chat.";
            case SECRET -> "I won't save that, because it looks like a password or a key. Memories go into your other chats, "
                    + "so they never keep one.";
        };
    }
}
