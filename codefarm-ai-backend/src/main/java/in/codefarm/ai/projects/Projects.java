package in.codefarm.ai.projects;

import java.util.UUID;

/** What other modules may ask about a project. */
public interface Projects {

    /** Throws {@code VALIDATION_FAILED} if the project doesn't exist or isn't the user's. */
    void requireOwn(UUID userId, UUID projectId);

    /** Empty if there are none, or the project is gone. */
    String instructions(UUID userId, UUID projectId);
}
