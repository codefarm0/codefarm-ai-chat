package in.codefarm.ai.llm;

public sealed interface LLMEvent {

    record ThinkingDelta(String text) implements LLMEvent {}

    record ContentDelta(String text) implements LLMEvent {}

    /** Always the last event of an answer that worked. */
    record Finished(FinishReason reason, int promptTokens, int completionTokens) implements LLMEvent {}
}
