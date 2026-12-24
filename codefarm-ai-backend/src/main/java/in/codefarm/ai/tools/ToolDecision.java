package in.codefarm.ai.tools;

import tools.jackson.databind.JsonNode;

/**
 * The user's answer to an approval.
 *
 * @param editedArguments what to run instead of the model's arguments, or null
 */
public record ToolDecision(Kind kind, JsonNode editedArguments) {

    public enum Kind {
        APPROVED,
        REJECTED,
        EXPIRED,
        /** The answer was stopped while it waited. */
        CANCELLED
    }

    /** What the model is told when the tool doesn't run. */
    public String messageForModel() {
        return switch (kind) {
            case REJECTED -> "The user declined, so the tool did not run. Do not ask for it again. "
                    + "Answer without it, and say briefly what you would have done.";
            case EXPIRED -> "The user did not answer in time, so the tool did not run. Answer without it.";
            default -> "";
        };
    }
}
