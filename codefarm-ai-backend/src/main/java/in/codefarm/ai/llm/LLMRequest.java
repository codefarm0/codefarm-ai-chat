package in.codefarm.ai.llm;

import java.util.List;

/**
 * @param maxOutputTokens where the answer is cut off
 * @param thinking whether a model that can think may do so
 * @param tools offered to the model; empty for none
 */
public record LLMRequest(Model model, List<LLMMessage> messages, int maxOutputTokens, boolean thinking, List<ToolSpec> tools) {

    /** With everything the model can do, and no tools. */
    public LLMRequest(Model model, List<LLMMessage> messages) {
        this(model, messages, model.maxOutputTokens(), true, List.of());
    }

    public LLMRequest(Model model, List<LLMMessage> messages, int maxOutputTokens, boolean thinking) {
        this(model, messages, maxOutputTokens, thinking, List.of());
    }

    /** The same, offering these tools. */
    public LLMRequest withTools(List<ToolSpec> offered) {
        return new LLMRequest(model, messages, maxOutputTokens, thinking, List.copyOf(offered));
    }
}
