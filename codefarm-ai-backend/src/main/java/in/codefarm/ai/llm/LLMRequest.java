package in.codefarm.ai.llm;

import java.util.List;

/**
 * @param maxOutputTokens where the answer is cut off
 * @param thinking whether a model that can think may do so
 */
public record LLMRequest(Model model, List<LLMMessage> messages, int maxOutputTokens, boolean thinking) {

    /** With everything the model can do. */
    public LLMRequest(Model model, List<LLMMessage> messages) {
        this(model, messages, model.maxOutputTokens(), true);
    }

    /** A rough estimate, at four characters per token. */
    public int estimatedPromptTokens() {
        return messages.stream().mapToInt(m -> estimateTokens(m.text())).sum();
    }

    public static int estimateTokens(String text) {
        return Math.ceilDiv(text.length(), 4);
    }
}
