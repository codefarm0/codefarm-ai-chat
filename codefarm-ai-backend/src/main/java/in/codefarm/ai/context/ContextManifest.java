package in.codefarm.ai.context;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonProperty;
import java.util.List;

/** What went into a prompt: counts, never content. The layers add up to the estimate. */
public record ContextManifest(int contextWindow, int estimatedPromptTokens, int reservedOutputTokens, List<Layer> layers) {

    /**
     * @param included how many items were used, or null if that says nothing
     * @param available how many there were
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Layer(Kind kind, int tokens, Integer included, Integer available) {}

    public enum Kind {
        @JsonProperty("system_instructions") SYSTEM_INSTRUCTIONS,
        @JsonProperty("custom_instructions") CUSTOM_INSTRUCTIONS,
        @JsonProperty("project_instructions") PROJECT_INSTRUCTIONS,
        @JsonProperty("current_request") CURRENT_REQUEST,
        @JsonProperty("recent_messages") RECENT_MESSAGES,
        @JsonProperty("document_passages") DOCUMENT_PASSAGES,
        @JsonProperty("memories") MEMORIES,
        @JsonProperty("summary") SUMMARY
    }
}
