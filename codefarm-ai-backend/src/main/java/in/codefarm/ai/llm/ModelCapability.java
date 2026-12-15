package in.codefarm.ai.llm;

import com.fasterxml.jackson.annotation.JsonProperty;

public enum ModelCapability {
    @JsonProperty("completion") COMPLETION,
    @JsonProperty("tools") TOOLS,
    @JsonProperty("thinking") THINKING
}
