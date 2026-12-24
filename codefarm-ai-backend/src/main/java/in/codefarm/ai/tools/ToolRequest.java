package in.codefarm.ai.tools;

import java.time.Instant;
import java.util.UUID;
import tools.jackson.databind.JsonNode;

/**
 * A recorded tool call, and what happens next.
 *
 * @param reason why it needs approval, or why it was refused
 * @param expiresAt when an approval expires, otherwise null
 * @param messageForModel for a refused call: what the model is told
 */
public record ToolRequest(UUID executionId, String name, JsonNode arguments, Next next, String reason, Instant expiresAt, String messageForModel) {

    public enum Next {
        RUN,
        ASK_USER,
        REFUSED
    }
}
