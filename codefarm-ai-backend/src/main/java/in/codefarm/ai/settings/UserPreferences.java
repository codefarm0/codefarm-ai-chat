package in.codefarm.ai.settings;

import in.codefarm.ai.llm.Model;
import java.util.UUID;

/** The settings that other modules act on. */
public interface UserPreferences {

    /** The user's choice, or the server's default if they made none or their model is no longer offered. */
    Model modelForNewChats(UUID userId);

    /** Empty if there are none. */
    String customInstructions(UUID userId);

    /** The global memory switch. On for a user who never changed it. */
    boolean memoryEnabled(UUID userId);
}
