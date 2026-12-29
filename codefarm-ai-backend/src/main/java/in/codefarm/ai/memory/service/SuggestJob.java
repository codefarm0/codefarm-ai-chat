package in.codefarm.ai.memory.service;

import in.codefarm.ai.conversation.Conversations;
import in.codefarm.ai.conversation.Conversations.HistoryMessage;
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
import in.codefarm.ai.memory.dto.MemoryOrigin;
import in.codefarm.ai.memory.dto.MemoryStatus;
import in.codefarm.ai.memory.repository.MemoryRepository;
import in.codefarm.ai.memory.repository.MemoryRepository.MemoryRow;
import in.codefarm.ai.settings.UserPreferences;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Component;

/**
 * Suggests memories from what the user wrote, while nobody waits for an answer. Only the user's own
 * message is read: an answer can repeat a web page or a file, which must not decide what is kept.
 * Suggestions are never used until the user accepts them, because a small model's judgement is weak.
 */
@Component
class SuggestJob implements JobHandler {

    private static final Logger log = LoggerFactory.getLogger(SuggestJob.class);

    static final String TYPE = "extract_memory_candidates";
    private static final int MAX_OUTPUT_TOKENS = 120;
    private static final int MAX_OUTPUT_TOKENS_THINKING = 1000;
    private static final int MAX_QUOTE = 1500;

    /** Measured on qwen2.5:7b and llama3.1:8b in {@code pnpm eval:memory}, which reads the same file. */
    static final String PROMPT = prompt("memory-suggestions@v1");

    private final Conversations conversations;
    private final UserPreferences preferences;
    private final MemoryRepository memories;
    private final ModelCatalog models;
    private final InferenceScheduler scheduler;
    private final LLMGateway gateway;

    SuggestJob(
            Conversations conversations,
            UserPreferences preferences,
            MemoryRepository memories,
            ModelCatalog models,
            InferenceScheduler scheduler,
            LLMGateway gateway) {
        this.conversations = conversations;
        this.preferences = preferences;
        this.memories = memories;
        this.models = models;
        this.scheduler = scheduler;
        this.gateway = gateway;
    }

    static void enqueue(JobQueue jobs, UUID userId, UUID conversationId, UUID questionId, UUID answerId) {
        jobs.enqueue(TYPE, Map.of(
                "userId", userId.toString(),
                "conversationId", conversationId.toString(),
                "questionId", questionId.toString(),
                "answerId", answerId.toString()), questionId.toString());
    }

    @Override
    public String type() {
        return TYPE;
    }

    @Override
    public void run(Map<String, String> payload) {
        UUID userId = UUID.fromString(payload.get("userId"));
        UUID conversationId = UUID.fromString(payload.get("conversationId"));
        UUID questionId = UUID.fromString(payload.get("questionId"));
        // The switch may have been turned off, or the chat deleted, since the answer.
        if (!preferences.memoryEnabled(userId) || conversations.isTemporary(conversationId)) {
            return;
        }
        List<HistoryMessage> branch = conversations.history(questionId);
        if (branch.isEmpty() || !branch.getLast().conversationId().equals(conversationId)) {
            return;
        }
        String message = branch.getLast().text();
        // The model that answered, so that Ollama needn't load another one.
        Model model = conversations.modelOf(UUID.fromString(payload.get("answerId")))
                .flatMap(models::find)
                .orElseGet(models::defaultModel);
        LLMRequest request = new LLMRequest(
                model,
                List.of(new LLMMessage(LLMMessage.Role.USER, PROMPT.formatted(start(message)))),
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
        List<String> known = memories.findAll(userId).stream().map(MemoryRow::content).toList();
        List<String> found = Suggestions.parse(reply.toString(), message, known);
        for (String content : found) {
            memories.insert(userId, content, MemoryOrigin.EXTRACTED, MemoryStatus.CANDIDATE, conversationId, questionId);
        }
        // Counts only: what the user wrote stays out of the log.
        log.info("Suggested {} memories for chat {} with {}", found.size(), conversationId, model.id());
    }

    private static String prompt(String name) {
        try {
            return new ClassPathResource("prompts/" + name + ".md").getContentAsString(StandardCharsets.UTF_8).strip();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    private static String start(String text) {
        return text.length() <= MAX_QUOTE ? text : text.substring(0, MAX_QUOTE);
    }
}
