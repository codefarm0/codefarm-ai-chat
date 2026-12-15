package in.codefarm.ai.llm;

import com.fasterxml.jackson.annotation.JsonProperty;

public enum FinishReason {
    @JsonProperty("stop") STOP,
    @JsonProperty("length") LENGTH,
    @JsonProperty("tool_limit") TOOL_LIMIT
}
