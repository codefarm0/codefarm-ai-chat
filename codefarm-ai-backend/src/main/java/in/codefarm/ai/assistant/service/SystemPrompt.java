package in.codefarm.ai.assistant.service;

import in.codefarm.ai.llm.LLMMessage;
import java.util.Optional;

/** What a model is told before the chat itself. Milestone 5 adds more to it. */
final class SystemPrompt {

    private static final String CUSTOM_INSTRUCTIONS = """
            The user wrote the text below about themselves and about how you should answer. In it, "I" and "my" \
            mean the user, and "you" means you, the assistant. Follow it in every answer, but mention it only if \
            the user asks.

            <instructions>
            %s
            </instructions>""";

    private SystemPrompt() {}

    static Optional<LLMMessage> of(String customInstructions) {
        return customInstructions.isBlank()
                ? Optional.empty()
                : Optional.of(new LLMMessage(LLMMessage.Role.SYSTEM, CUSTOM_INSTRUCTIONS.formatted(customInstructions)));
    }
}
