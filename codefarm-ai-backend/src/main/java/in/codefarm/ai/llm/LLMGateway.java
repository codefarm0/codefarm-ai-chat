package in.codefarm.ai.llm;

import java.util.function.Consumer;

/** Asks a model for an answer. */
public interface LLMGateway {

    /** Blocks until the answer is complete, and calls {@code onEvent} in this thread. Throws if it fails. */
    void stream(LLMRequest request, Consumer<LLMEvent> onEvent);
}
