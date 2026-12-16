package in.codefarm.ai.assistant.service;

import in.codefarm.ai.conversation.Conversations;
import in.codefarm.ai.conversation.Conversations.Untitled;
import in.codefarm.ai.jobs.JobHandler;
import in.codefarm.ai.jobs.JobPostponedException;
import in.codefarm.ai.jobs.JobQueue;
import in.codefarm.ai.llm.InferenceScheduler;
import in.codefarm.ai.llm.LLMEvent;
import in.codefarm.ai.llm.LLMGateway;
import in.codefarm.ai.llm.LLMMessage;
import in.codefarm.ai.llm.LLMRequest;
import in.codefarm.ai.llm.Model;
import in.codefarm.ai.llm.ModelCapability;
import in.codefarm.ai.llm.ModelCatalog;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Component;

/** Lets the model name a chat, while nobody is waiting for an answer. */
@Component
class TitleJob implements JobHandler {

    private static final String TYPE = "generate_title";
    private static final int MAX_OUTPUT_TOKENS = 40;
    /** Some models, such as deepseek-r1, think even when they are asked not to, and that counts as output. */
    private static final int MAX_OUTPUT_TOKENS_THINKING = 1000;
    private static final int MAX_LENGTH = 60;
    /** The beginning tells what a chat is about, and a short prompt is quick. */
    private static final int MAX_QUOTE = 1000;

    private static final String PROMPT = """
            Write a title for the conversation below. Use at most six words, in the language of the question. \
            Reply with the title only, without quotes.

            <question>
            %s
            </question>
            <answer>
            %s
            </answer>""";

    private final Conversations conversations;
    private final ModelCatalog models;
    private final InferenceScheduler scheduler;
    private final LLMGateway gateway;

    TitleJob(Conversations conversations, ModelCatalog models, InferenceScheduler scheduler, LLMGateway gateway) {
        this.conversations = conversations;
        this.models = models;
        this.scheduler = scheduler;
        this.gateway = gateway;
    }

    static void enqueue(JobQueue jobs, UUID conversationId) {
        jobs.enqueue(TYPE, Map.of("conversationId", conversationId.toString()), conversationId.toString());
    }

    @Override
    public String type() {
        return TYPE;
    }

    @Override
    public void run(Map<String, String> payload) {
        UUID conversationId = UUID.fromString(payload.get("conversationId"));
        Untitled chat = conversations.findUntitled(conversationId).orElse(null);
        if (chat == null) {
            return;
        }
        // The model that answered, with the same context size. Anything else would make Ollama load it again.
        Model model = models.get(chat.modelId());
        LLMRequest request = new LLMRequest(
                model,
                List.of(new LLMMessage(LLMMessage.Role.USER, PROMPT.formatted(start(chat.question()), start(chat.answer())))),
                model.can(ModelCapability.THINKING) ? MAX_OUTPUT_TOKENS_THINKING : MAX_OUTPUT_TOKENS,
                false);
        StringBuilder reply = new StringBuilder();
        boolean finished = scheduler.runIfIdle(cancellation -> gateway.stream(request, cancellation, event -> {
            if (event instanceof LLMEvent.ContentDelta(String text)) {
                reply.append(text);
            }
        }));
        if (!finished) {
            throw new JobPostponedException("Answers come first");
        }
        String title = clean(reply.toString());
        if (title.isEmpty()) {
            throw new IllegalStateException("The model returned no title");
        }
        conversations.setGeneratedTitle(conversationId, title);
    }

    private static String start(String text) {
        return text.length() <= MAX_QUOTE ? text : text.substring(0, MAX_QUOTE);
    }

    /** Models like to add "Title:", quotes or bold type, whatever they are told. */
    static String clean(String reply) {
        String title = reply.lines()
                .map(line -> line
                        .replaceFirst("^[\\s#*_\"'“”‘’`]+", "")
                        .replaceFirst("(?i)^title\\s*:", "")
                        .replaceFirst("^[\\s*_\"'“”‘’`]+", "")
                        .replaceFirst("[\\s*_\"'“”‘’`.]+$", "")
                        .replaceAll("\\s+", " "))
                .filter(line -> !line.isEmpty())
                .findFirst()
                .orElse("");
        if (title.codePointCount(0, title.length()) <= MAX_LENGTH) {
            return title;
        }
        String cut = title.substring(0, title.offsetByCodePoints(0, MAX_LENGTH));
        int space = cut.lastIndexOf(' ');
        return (space > 0 ? cut.substring(0, space) : cut) + "…";
    }
}
