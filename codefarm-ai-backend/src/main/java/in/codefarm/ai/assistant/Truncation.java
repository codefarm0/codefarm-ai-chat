package in.codefarm.ai.assistant;

import com.fasterxml.jackson.annotation.JsonProperty;

/** Ollama cuts a prompt that is too long without an error. Its token count gives it away. */
public enum Truncation {
    @JsonProperty("none") NONE,
    @JsonProperty("suspected") SUSPECTED;

    /** Below this, the estimate is too rough to compare with. */
    private static final int MIN_ESTIMATE = 1000;

    public static Truncation of(int countedTokens, int estimatedTokens) {
        return estimatedTokens >= MIN_ESTIMATE && countedTokens < estimatedTokens * 0.6 ? SUSPECTED : NONE;
    }
}
