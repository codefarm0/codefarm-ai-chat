package in.codefarm.ai.context.service;

import in.codefarm.ai.conversation.Conversations;
import in.codefarm.ai.conversation.Conversations.ActiveBranch;
import in.codefarm.ai.jobs.JobHandler;
import in.codefarm.ai.jobs.JobPostponedException;
import in.codefarm.ai.jobs.JobQueue;
import in.codefarm.ai.llm.InferenceScheduler;
import in.codefarm.ai.llm.Model;
import in.codefarm.ai.llm.ModelCatalog;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Component;

/** Summarizes a chat while nobody is waiting, long before the summary is needed. */
@Component
class SummaryJob implements JobHandler {

    private static final String TYPE = "summarize_conversation";

    private final Conversations conversations;
    private final ContextService contexts;
    private final Summarizer summarizer;
    private final ContextProperties properties;
    private final ModelCatalog models;
    private final InferenceScheduler scheduler;

    SummaryJob(
            Conversations conversations,
            ContextService contexts,
            Summarizer summarizer,
            ContextProperties properties,
            ModelCatalog models,
            InferenceScheduler scheduler) {
        this.conversations = conversations;
        this.contexts = contexts;
        this.summarizer = summarizer;
        this.properties = properties;
        this.models = models;
        this.scheduler = scheduler;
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
        ActiveBranch branch = conversations.activeBranch(conversationId).orElse(null);
        if (branch == null) {
            return;
        }
        // The model that answered last is probably still in memory.
        Model model = models.get(branch.modelId());
        if (!contexts.needsSummary(conversationId, branch.messages(), model)) {
            return;
        }
        TokenBudget budget = properties.budgetFor(model);
        boolean finished = scheduler.runIfIdle(cancellation -> summarizer.summarize(
                branch.messages(), model, budget, contexts.counterFor(model), budget.keepRecent(), cancellation));
        if (!finished) {
            throw new JobPostponedException("Answers come first");
        }
    }
}
