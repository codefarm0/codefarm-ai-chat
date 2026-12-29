package in.codefarm.ai.assistants;

import java.util.Optional;
import java.util.Set;
import java.util.UUID;

/** What other modules may ask about an assistant. */
public interface Assistants {

    /** A built-in assistant, or one of the user's own. Empty for anything else. */
    Optional<Profile> find(UUID userId, UUID assistantId);

    /**
     * What answering as this assistant takes.
     *
     * @param promptVersion recorded with each answer, for example "assistant/tutor@v1"
     * @param defaultModelId null to use the user's default
     * @param allowedTools the only tools it may use
     */
    record Profile(
            UUID id, String name, String instructions, String promptVersion, String defaultModelId, Set<String> allowedTools, boolean builtIn) {}
}
