package in.codefarm.ai.context.service;

import in.codefarm.ai.context.AssistantPrompt;
import in.codefarm.ai.common.ApiException;
import in.codefarm.ai.common.ErrorCode;
import in.codefarm.ai.context.AssembledContext;
import in.codefarm.ai.context.ContextBuilder;
import in.codefarm.ai.context.repository.SummaryRepository;
import in.codefarm.ai.context.repository.TokenRatioRepository;
import in.codefarm.ai.conversation.Conversations;
import in.codefarm.ai.conversation.Conversations.HistoryMessage;
import in.codefarm.ai.conversation.MessageRole;
import in.codefarm.ai.context.PromptTools;
import in.codefarm.ai.context.Source;
import in.codefarm.ai.documents.Documents;
import in.codefarm.ai.documents.Passage;
import in.codefarm.ai.documents.Scope;
import in.codefarm.ai.jobs.JobQueue;
import in.codefarm.ai.memory.Memories;
import in.codefarm.ai.projects.Projects;
import java.util.ArrayList;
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
    private final Documents documents;
    private final Projects projects;
    private final Memories memories;

    ContextService(
            Conversations conversations,
            UserPreferences preferences,
            SummaryRepository summaries,
            TokenRatioRepository ratios,
            Summarizer summarizer,
            JobQueue jobs,
            ContextProperties properties,
            Documents documents,
            Projects projects,
            Memories memories) {
        this.conversations = conversations;
        this.preferences = preferences;
        this.summaries = summaries;
        this.ratios = ratios;
        this.summarizer = summarizer;
        this.jobs = jobs;
        this.properties = properties;
        this.documents = documents;
        this.projects = projects;
        this.memories = memories;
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
    public Optional<AssembledContext> build(UUID userId, UUID conversationId, UUID questionId, Model model, PromptTools tools,
            AssistantPrompt assistant, Cancellation cancellation) {
        List<HistoryMessage> branch = conversations.history(questionId);
        if (branch.isEmpty()) {
            return Optional.empty();
        }
        List<HistoryMessage> earlier = branch.subList(0, branch.size() - 1);
        HistoryMessage question = branch.getLast();
        UUID projectId = conversations.projectOf(conversationId).orElse(null);
        ContextAssembler assembler = assembler(
                userId, model, earlier.stream().map(ContextService::toLLMMessage).toList(), question.text()).withTools(tools).withAssistant(assistant);
        refuseIfTooLarge(assembler, model);
        assembler = withFiles(assembler, userId, conversationId, projectId, question, cancellation);
        assembler = withMemories(assembler, userId, question.text());
        if (cancellation.isCancelled()) {
            return Optional.empty();
        }

        Optional<AssembledContext> context = assembler.assemble(summariesOf(conversationId, earlier));
        if (context.isEmpty()) {
            // Two long messages in a row can be faster than the background job.
            summarizeNow(earlier, model, assembler, cancellation);
            if (cancellation.isCancelled()) {
                return Optional.empty();
            }
            context = assembler.assemble(summariesOf(conversationId, earlier));
        }
        ContextAssembler last = assembler;
        return context.or(() -> {
            log.warn("Chat {} is too long and has no usable summary, so its oldest messages are left out", conversationId);
            return Optional.of(last.assembleWithoutOldest());
        });
    }

    /**
     * Adds the project's instructions and passages from the files this chat may use. Passages from
     * files sent with the question come first. Passages are cut to their budget, and fewer still are
     * used if the question wouldn't fit next to them.
     */
    private ContextAssembler withFiles(
            ContextAssembler plain, UUID userId, UUID conversationId, UUID projectId, HistoryMessage question, Cancellation cancellation) {
        String project = projectId == null ? "" : projects.instructions(userId, projectId);
        Scope scope = Scope.chat(conversationId, projectId);
        List<Passage> found = new ArrayList<>();
        if (documents.hasReadyFiles(userId, scope)) {
            if (!question.attachmentIds().isEmpty()) {
                found.addAll(documents.retrieve(userId, question.text(), scope, question.attachmentIds(), properties.attachedPassages()));
            }
            documents.retrieve(userId, question.text(), scope, null, properties.maxPassages()).stream()
                    .filter(p -> found.stream().noneMatch(f -> f.documentId().equals(p.documentId()) && f.chunkIndex() == p.chunkIndex()))
                    .forEach(found::add);
        }
        if (cancellation.isCancelled()) {
            return plain;
        }
        List<Source> sources = new ArrayList<>();
        double units = 0;
        for (Passage p : found) {
            Source source = Source.of(sources.size() + 1, p);
            units += TokenCounter.units(Prompts.documents(List.of(source)));
            if (plain.counter().tokens(units) > plain.budget().passages()) {
                break;
            }
            sources.add(source);
        }
        ContextAssembler assembler = new ContextAssembler(plain.budget(), plain.counter(), plain.customInstructions(), project,
                plain.earlier(), plain.question(), List.copyOf(sources), found.size(), plain.tools(), List.of(), 0, plain.assistant());
        while (!assembler.questionFits() && !assembler.sources().isEmpty()) {
            assembler = assembler.withSources(assembler.sources().subList(0, assembler.sources().size() - 1));
        }
        return assembler;
    }

    /**
     * Adds the memories that fit the question, best first, as many as their budget holds. Fewer if
     * the question wouldn't fit next to them: the question matters more.
     */
    private ContextAssembler withMemories(ContextAssembler assembler, UUID userId, String question) {
        Memories.Recall recall = memories.relevant(userId, question, properties.maxMemories());
        List<String> chosen = new ArrayList<>();
        for (String memory : recall.memories()) {
            List<String> more = new ArrayList<>(chosen);
            more.add(memory);
            if (assembler.counter().tokens(TokenCounter.units(Prompts.memories(more))) > assembler.budget().memories()) {
                break;
            }
            chosen = more;
        }
        ContextAssembler with = assembler.withMemories(chosen, recall.available());
        while (!with.questionFits() && !with.memories().isEmpty()) {
            with = with.withMemories(with.memories().subList(0, with.memories().size() - 1), recall.available());
        }
        return with;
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
