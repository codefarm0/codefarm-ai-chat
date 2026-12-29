package in.codefarm.ai.context;

import in.codefarm.ai.llm.Cancellation;
import in.codefarm.ai.llm.Model;
import java.util.Optional;
import java.util.UUID;

public interface ContextBuilder {

    /** Throws {@code CONTEXT_TOO_LARGE} if this message doesn't fit, however much of the chat is left out. */
    void refuseIfTooLarge(UUID userId, Model model, String text);

    /**
     * Puts the prompt for a question together. Usually instant. If the chat has outgrown the model
     * and no summary is ready, it writes one first, so call it only while holding the model.
     *
     * @return empty if it was cancelled, or the chat is gone
     */
    Optional<AssembledContext> build(UUID userId, UUID conversationId, UUID questionId, Model model, PromptTools tools,
            AssistantPrompt assistant, Cancellation cancellation);

    /** Without tools, as the general assistant. */
    default Optional<AssembledContext> build(UUID userId, UUID conversationId, UUID questionId, Model model, Cancellation cancellation) {
        return build(userId, conversationId, questionId, model, PromptTools.NONE, null, cancellation);
    }

    /**
     * Learns from the model's own token count, and has a summary written in good time.
     *
     * @param countedTokens null if the model probably didn't see the whole prompt
     */
    void answered(UUID conversationId, UUID answerId, Model model, AssembledContext context, Integer countedTokens);
}
