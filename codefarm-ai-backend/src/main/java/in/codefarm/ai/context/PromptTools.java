package in.codefarm.ai.context;

/**
 * The tools offered with a prompt. They take room in the window like any text, so they are counted
 * with the user's message ("Your message and tools").
 *
 * @param instructions added to the system message
 * @param definitions what the runtime adds for the tools, only to be counted
 * @param version of the instructions, added to the prompt version
 */
public record PromptTools(String instructions, String definitions, String version) {

    public static final PromptTools NONE = new PromptTools("", "", null);

    public boolean none() {
        return instructions.isEmpty() && definitions.isEmpty();
    }
}
