package in.codefarm.ai.llm;

import java.util.function.Consumer;

/** Asks a model for an answer. */
public interface LLMGateway {

    /**
     * Blocks until the answer is complete, and calls {@code onEvent} in this thread. Returns early,
     * without {@link LLMEvent.Finished}, once it is cancelled. If the model fails, throws an
     * {@code ApiException} with a message for the user.
     */
    void stream(LLMRequest request, Cancellation cancellation, Consumer<LLMEvent> onEvent);
}
