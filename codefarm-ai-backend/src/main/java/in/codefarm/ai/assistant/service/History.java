package in.codefarm.ai.assistant.service;

import in.codefarm.ai.llm.LLMMessage;
import in.codefarm.ai.llm.LLMRequest;
import java.util.LinkedList;
import java.util.List;

/** Chooses what a model sees of a long chat: the newest messages that fit. Milestone 5 adds summaries. */
final class History {

    private History() {}

    /** The last message is always kept. The result starts with a question, never with half of a turn. */
    static List<LLMMessage> fitting(List<LLMMessage> messages, int maxTokens) {
        LinkedList<LLMMessage> kept = new LinkedList<>();
        int tokens = 0;
        for (LLMMessage message : messages.reversed()) {
            tokens += LLMRequest.estimateTokens(message.text());
            if (!kept.isEmpty() && tokens > maxTokens) {
                break;
            }
            // Answers that failed before their first word have no text.
            if (!message.text().isBlank()) {
                kept.addFirst(message);
            }
        }
        while (kept.size() > 1 && kept.getFirst().role() == LLMMessage.Role.ASSISTANT) {
            kept.removeFirst();
        }
        return List.copyOf(kept);
    }
}
