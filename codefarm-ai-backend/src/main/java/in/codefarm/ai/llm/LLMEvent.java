package in.codefarm.ai.llm;

import java.util.List;

public sealed interface LLMEvent {

    record ThinkingDelta(String text) implements LLMEvent {}

    record ContentDelta(String text) implements LLMEvent {}

    /** The model wants these tools to run. Comes before {@link Finished}. */
    record ToolCallsRequested(List<ToolCall> calls) implements LLMEvent {}

    /** Always the last event of an answer that worked. */
    record Finished(FinishReason reason, int promptTokens, int completionTokens) implements LLMEvent {}
}
