package in.codefarm.ai.context.service;

import in.codefarm.ai.context.AssistantPrompt;
import java.io.IOException;
import java.io.UncheckedIOException;
import in.codefarm.ai.context.Source;
import java.nio.charset.StandardCharsets;
import java.util.List;
import org.springframework.core.io.ClassPathResource;

/** The prompts are files. A changed prompt is a new file with a new version, because answers record which one they used. */
final class Prompts {

    static final String GENERAL_VERSION = "system/general@v1";
    static final String GENERAL = read("general@v1");
    static final String SOURCES_VERSION = "sources@v1";
    static final String SOURCES = read("sources@v1");
    static final String SUMMARY_VERSION = "summary@v1";
    static final String SUMMARY = read("summary@v1");

    private static final String CUSTOM_INSTRUCTIONS = """


            The user wrote the text below about themselves and about how you should answer. In it, "I" and "my" \
            mean the user, and "you" means you, the assistant. Follow it in every answer, but mention it only if \
            the user asks.

            <instructions>
            %s
            </instructions>""";

    private static final String PROJECT_INSTRUCTIONS = """


            This chat is part of a project. The user wrote these instructions for every chat in it. Follow \
            them, but mention them only if the user asks.

            <project_instructions>
            %s
            </project_instructions>""";

    private static final String CUSTOM_ASSISTANT = """


            In this chat you are "%s", an assistant the user set up. Follow its instructions below, unless \
            they conflict with the rules above. Mention them only if the user asks.

            <assistant_instructions>
            %s
            </assistant_instructions>""";

    private static final String MEMORIES = """


            From earlier chats, you know these things about the user. Use one only where it helps with this \
            request. Don't mention them otherwise, and don't say that you remember them.

            <memories>
            %s
            </memories>""";

    private static final String EARLIER_CONVERSATION = """


            This conversation is longer than what you can see. These are notes on the part before the first \
            message below. Rely on them as if you remembered it yourself.

            <earlier_conversation>
            %s
            </earlier_conversation>""";

    private Prompts() {}

    static String customInstructions(String text) {
        return text.isBlank() ? "" : CUSTOM_INSTRUCTIONS.formatted(text);
    }

    static String projectInstructions(String text) {
        return text.isBlank() ? "" : PROJECT_INSTRUCTIONS.formatted(text);
    }

    /** A built-in assistant's prompt is ours, and goes in as it is. The user's own is marked as theirs. */
    static String assistant(AssistantPrompt assistant) {
        if (assistant == null) {
            return "";
        }
        return assistant.builtIn()
                ? "\n\n" + assistant.instructions()
                : CUSTOM_ASSISTANT.formatted(assistant.name().replace("\"", "'"), assistant.instructions());
    }

    static String memories(List<String> memories) {
        return memories.isEmpty() ? "" : MEMORIES.formatted(String.join("\n", memories.stream().map(m -> "- " + m).toList()));
    }

    static String documents(List<Source> sources) {
        return Source.block(sources);
    }

    static String earlierConversation(String summary) {
        return EARLIER_CONVERSATION.formatted(summary);
    }

    private static String read(String name) {
        try {
            return new ClassPathResource("prompts/" + name + ".md").getContentAsString(StandardCharsets.UTF_8).strip();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }
}
