package in.codefarm.ai.llm;

import java.util.List;

/**
 * @param toolCalls what an assistant message asked for, otherwise empty
 * @param toolCallId for a TOOL message: which call it answers
 * @param toolName for a TOOL message: the tool that answered
 */
public record LLMMessage(Role role, String text, List<ToolCall> toolCalls, String toolCallId, String toolName) {

    public enum Role {
        SYSTEM,
        USER,
        ASSISTANT,
        TOOL
    }

    public LLMMessage(Role role, String text) {
        this(role, text, List.of(), null, null);
    }

    public static LLMMessage askedFor(String text, List<ToolCall> calls) {
        return new LLMMessage(Role.ASSISTANT, text, List.copyOf(calls), null, null);
    }

    public static LLMMessage toolResult(ToolCall call, String result) {
        return new LLMMessage(Role.TOOL, result, List.of(), call.id(), call.name());
    }
}
