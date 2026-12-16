package in.codefarm.ai.context.service;

import in.codefarm.ai.common.ApiException;
import in.codefarm.ai.common.ErrorCode;
import in.codefarm.ai.context.AssembledContext;
import in.codefarm.ai.context.ContextBuilder;
import in.codefarm.ai.context.repository.SummaryRepository;
import in.codefarm.ai.context.repository.TokenRatioRepository;
import in.codefarm.ai.conversation.Conversations;
import in.codefarm.ai.conversation.Conversations.HistoryMessage;
import in.codefarm.ai.conversation.MessageRole;
import in.codefarm.ai.jobs.JobQueue;
import in.codefarm.ai.llm.Cancellation;
import in.codefarm.ai.llm.LLMMessage;
import in.codefarm.ai.llm.Model;
import in.codefarm.ai.settings.UserPreferences;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

@Service
class ContextService implements ContextBuilder {

    private static final Logger log = LoggerFactory.getLogger(ContextService.class);

    /** Below this, the chat format weighs more than the text, and the ratio would be noise. */
    private static final double MIN_UNITS_TO_LEARN = 300;

    private final Conversations conversations;
    private final UserPreferences preferences;
    private final SummaryRepository summaries;
    private final TokenRatioRepository ratios;
    private final Summarizer summarizer;
    private final JobQueue jobs;
    private final ContextProperties properties;

    ContextService(
            Conversations conversations,
            UserPreferences preferences,
            SummaryRepository summaries,
            TokenRatioRepository ratios,
            Summarizer summarizer,
            JobQueue jobs,
            ContextProperties properties) {
        this.conversations = conversations;
        this.preferences = preferences;
        this.summaries = summaries;
        this.ratios = ratios;
        this.summarizer = summarizer;
        this.jobs = jobs;
        this.properties = properties;
    }

    @Override
    public void refuseIfTooLarge(UUID userId, Model model, String text) {
        refuseIfTooLarge(assembler(userId, model, List.of(), text), model);
    }

    private static void refuseIfTooLarge(ContextAssembler assembler, Model model) {
        if (!assembler.questionFits()) {
            int size = assembler.counter().tokens(assembler.question().text());
            int limit = size + assembler.tokensForMessages();
            throw new ApiException(ErrorCode.CONTEXT_TOO_LARGE, "This message is about %dK tokens. %s can take %dK, so nothing was sent."
                    .formatted(Math.ceilDiv(size, 1024), model.displayName(), limit / 1024));
        }
    }

    @Override
    public Optional<AssembledContext> build(
            UUID userId, UUID conversationId, UUID questionId, Model model, Cancellation cancellation) {
        List<HistoryMessage> branch = conversations.history(questionId);
        if (branch.isEmpty()) {
            return Optional.empty();
        }
        List<HistoryMessage> earlier = branch.subList(0, branch.size() - 1);
        ContextAssembler assembler = assembler(
                userId, model, earlier.stream().map(ContextService::toLLMMessage).toList(), branch.getLast().text());
        refuseIfTooLarge(assembler, model);

        Optional<AssembledContext> context = assembler.assemble(summariesOf(conversationId, earlier));
        if (context.isEmpty()) {
            // Two long messages in a row can be faster than the background job.
            summarizeNow(earlier, model, assembler, cancellation);
            if (cancellation.isCancelled()) {
                return Optional.empty();
            }
            context = assembler.assemble(summariesOf(conversationId, earlier));
        }
        return context.or(() -> {
            log.warn("Chat {} is too long and has no usable summary, so its oldest messages are left out", conversationId);
            return Optional.of(assembler.assembleWithoutOldest());
        });
    }

    private void summarizeNow(List<HistoryMessage> earlier, Model model, ContextAssembler assembler, Cancellation cancellation) {
        int keep = Math.min(assembler.budget().keepRecent(), assembler.tokensForMessages());
        try {
            summarizer.summarize(earlier, model, assembler.budget(), assembler.counter(), keep, cancellation);
        } catch (ApiException e) {
            // The model can't be reached, so it couldn't answer either.
            throw e;
        } catch (RuntimeException e) {
            log.warn("Could not summarize a chat before its answer", e);
        }
    }

    @Override
    public void answered(UUID conversationId, UUID answerId, Model model, AssembledContext context, Integer countedTokens) {
        if (countedTokens != null && context.units() >= MIN_UNITS_TO_LEARN) {
            ratios.learn(model.id(), TokenCounter.clamp(countedTokens / context.units()), TokenCounter.START);
        }
        List<HistoryMessage> branch = conversations.history(answerId);
        if (!branch.isEmpty() && needsSummary(conversationId, branch, model)) {
            SummaryJob.enqueue(jobs, conversationId);
        }
    }

    boolean needsSummary(UUID conversationId, List<HistoryMessage> branch, Model model) {
        List<ContextAssembler.Summary> known = summariesOf(conversationId, branch);
        int covered = known.isEmpty() ? 0 : known.getLast().covered();
        double units = branch.subList(covered, branch.size()).stream()
                .mapToDouble(m -> TokenCounter.units(toLLMMessage(m)))
                .sum();
        return counterFor(model).tokens(units) > properties.budgetFor(model).summarizeAt();
    }

    TokenCounter counterFor(Model model) {
        return new TokenCounter(ratios.find(model.id()).orElse(TokenCounter.START));
    }

    private List<ContextAssembler.Summary> summariesOf(UUID conversationId, List<HistoryMessage> branch) {
        return Summaries.onBranch(summaries.findAll(conversationId), branch);
    }

    private ContextAssembler assembler(UUID userId, Model model, List<LLMMessage> earlier, String question) {
        return new ContextAssembler(
                properties.budgetFor(model),
                counterFor(model),
                preferences.customInstructions(userId),
                earlier,
                new LLMMessage(LLMMessage.Role.USER, question));
    }

    private static LLMMessage toLLMMessage(HistoryMessage message) {
        return new LLMMessage(
                message.role() == MessageRole.USER ? LLMMessage.Role.USER : LLMMessage.Role.ASSISTANT, message.text());
    }
}
