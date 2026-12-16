package in.codefarm.ai.assistant;

import com.fasterxml.jackson.annotation.JsonProperty;
import in.codefarm.ai.context.ContextManifest;

/** Ollama cuts a prompt that is too long without an error. Its token count gives it away. */
public enum Truncation {
    @JsonProperty("none") NONE,
    @JsonProperty("suspected") SUSPECTED;

    /**
     * There are two ways it does that. A chat loses its oldest messages, and the count ends up just
     * below the window. A single message loses its middle, and the count is half of the window, plus 2.
     */
    public static Truncation of(int countedTokens, ContextManifest sent) {
        int window = sent.contextWindow();
        boolean overTheLimit = countedTokens > window - sent.reservedOutputTokens();
        boolean half = Math.abs(countedTokens - window / 2) <= 4 && sent.estimatedPromptTokens() > countedTokens * 1.1;
        return overTheLimit || half ? SUSPECTED : NONE;
    }
}
