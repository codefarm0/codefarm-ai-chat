package in.codefarm.ai.llm;

import java.util.List;

public record LLMRequest(Model model, List<LLMMessage> messages) {

    /** A rough estimate, at four characters per token. */
    public int estimatedPromptTokens() {
        return messages.stream().mapToInt(m -> estimateTokens(m.text())).sum();
    }

    public static int estimateTokens(String text) {
        return Math.ceilDiv(text.length(), 4);
    }
}
