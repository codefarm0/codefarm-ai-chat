package in.codefarm.ai.conversation;

import com.fasterxml.jackson.annotation.JsonProperty;

/** What a user thinks of an answer. */
public enum Rating {
    @JsonProperty("up") UP,
    @JsonProperty("down") DOWN
}
