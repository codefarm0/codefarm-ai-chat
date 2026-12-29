package in.codefarm.ai.context;

/**
 * Who answers, as the prompt needs it. The assistant module decides who that is.
 *
 * @param builtIn true for our own prompt, false for instructions the user wrote
 * @param version recorded with the answer, for example "assistant/tutor@v1"
 */
public record AssistantPrompt(String name, String instructions, String version, boolean builtIn) {}
