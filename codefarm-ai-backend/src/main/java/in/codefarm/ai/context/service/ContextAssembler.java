package in.codefarm.ai.context.service;

import in.codefarm.ai.context.AssistantPrompt;
import in.codefarm.ai.context.AssembledContext;
import in.codefarm.ai.context.ContextManifest;
import in.codefarm.ai.context.ContextManifest.Kind;
import in.codefarm.ai.context.ContextManifest.Layer;
import in.codefarm.ai.context.PromptTools;
import in.codefarm.ai.context.Source;
import in.codefarm.ai.llm.LLMMessage;
import in.codefarm.ai.llm.LLMMessage.Role;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Optional;

/**
 * Chooses what goes into a prompt. The same input always gives the same prompt, which also lets Ollama
 * reuse the beginning it has read before.
 *
 * @param customInstructions empty if there are none
 * @param projectInstructions empty if there are none, or the chat isn't in a project
 * @param earlier the branch before the question, with blank messages where an answer failed
 * @param sources passages from files, numbered from 1, already cut to their budget
 * @param passagesFound how many passages the search returned, before they were cut
 * @param tools offered with the prompt, counted with the question
 * @param memories relevant memories, best first, already cut to their budget
 * @param memoriesAvailable how many active memories the user has
 * @param assistant who answers, or null for the general assistant
 */
record ContextAssembler(
        TokenBudget budget,
        TokenCounter counter,
        String customInstructions,
        String projectInstructions,
        List<LLMMessage> earlier,
        LLMMessage question,
        List<Source> sources,
        int passagesFound,
        PromptTools tools,
        List<String> memories,
        int memoriesAvailable,
        AssistantPrompt assistant) {

    /** Without files or tools, as before Milestone 7. */
    ContextAssembler(TokenBudget budget, TokenCounter counter, String customInstructions, List<LLMMessage> earlier, LLMMessage question) {
        this(budget, counter, customInstructions, "", earlier, question, List.of(), 0, PromptTools.NONE, List.of(), 0, null);
    }

    /** The same, with fewer passages. */
    ContextAssembler withSources(List<Source> fewer) {
        return new ContextAssembler(budget, counter, customInstructions, projectInstructions, earlier, question, fewer, passagesFound, tools,
                memories, memoriesAvailable, assistant);
    }

    ContextAssembler withTools(PromptTools offered) {
        return new ContextAssembler(budget, counter, customInstructions, projectInstructions, earlier, question, sources, passagesFound, offered,
                memories, memoriesAvailable, assistant);
    }

    /** The same, with these memories. */
    ContextAssembler withMemories(List<String> chosen, int available) {
        return new ContextAssembler(budget, counter, customInstructions, projectInstructions, earlier, question, sources, passagesFound, tools,
                List.copyOf(chosen), available, assistant);
    }

    /** The same, answering as this assistant. */
    ContextAssembler withAssistant(AssistantPrompt who) {
        return new ContextAssembler(budget, counter, customInstructions, projectInstructions, earlier, question, sources, passagesFound, tools,
                memories, memoriesAvailable, who);
    }

    /** @param covered how many messages of {@code earlier} it stands for */
    record Summary(int covered, String text) {}

    /**
     * The whole chat if it fits. Otherwise the summary that covers least and still makes it fit, so
     * that as much as possible stays word for word. Empty if nothing fits.
     */
    Optional<AssembledContext> assemble(List<Summary> summaries) {
        AssembledContext whole = build(null, 0);
        if (fits(whole)) {
            return Optional.of(whole);
        }
        return summaries.stream()
                .sorted(Comparator.comparingInt(Summary::covered))
                .map(summary -> build(summary, summary.covered()))
                .filter(this::fits)
                .findFirst();
    }

    /** For when no summary could be written: an answer that has forgotten something is better than none. */
    AssembledContext assembleWithoutOldest() {
        for (int from = 1; from < earlier.size(); from++) {
            if (earlier.get(from).role() == Role.USER) {
                AssembledContext context = build(null, from);
                if (fits(context)) {
                    return context;
                }
            }
        }
        return build(null, earlier.size());
    }

    /** Whether the question could be sent with a full summary and nothing else. */
    boolean questionFits() {
        return tokensForMessages() >= 0;
    }

    /** What is left for earlier messages next to a full summary. */
    int tokensForMessages() {
        return budget.prompt() - budget.summary() - build(null, earlier.size()).manifest().estimatedPromptTokens();
    }

    private boolean fits(AssembledContext context) {
        return context.manifest().estimatedPromptTokens() <= budget.prompt();
    }

    private AssembledContext build(Summary summary, int from) {
        String custom = Prompts.customInstructions(customInstructions);
        String project = Prompts.projectInstructions(projectInstructions);
        String remembered = Prompts.memories(memories);
        String notes = summary == null ? "" : Prompts.earlierConversation(summary.text());
        // The assistant comes right after who the model is, before the rules for sources and tools.
        String system = Prompts.GENERAL + Prompts.assistant(assistant) + (sources.isEmpty() ? "" : "\n\n" + Prompts.SOURCES)
                + (tools.instructions().isEmpty() ? "" : "\n\n" + tools.instructions());
        String documents = sources.isEmpty() ? "" : Prompts.documents(sources);
        List<LLMMessage> recent = earlier.subList(from, earlier.size()).stream().filter(m -> !m.text().isBlank()).toList();

        double toolUnits = TokenCounter.units(tools.instructions()) + TokenCounter.units(tools.definitions());
        double systemUnits = TokenCounter.UNITS_PER_PROMPT + TokenCounter.UNITS_PER_MESSAGE + TokenCounter.units(system) - TokenCounter.units(tools.instructions());
        double customUnits = TokenCounter.units(custom);
        double projectUnits = TokenCounter.units(project);
        double memoryUnits = TokenCounter.units(remembered);
        double documentsUnits = TokenCounter.units(documents);
        double questionUnits = TokenCounter.units(question) + toolUnits;
        double recentUnits = recent.stream().mapToDouble(TokenCounter::units).sum();
        double notesUnits = TokenCounter.units(notes);
        List<Layer> layers = List.of(
                new Layer(Kind.SYSTEM_INSTRUCTIONS, counter.tokens(systemUnits), null, null),
                new Layer(Kind.CUSTOM_INSTRUCTIONS, counter.tokens(customUnits), custom.isEmpty() ? 0 : 1, null),
                new Layer(Kind.PROJECT_INSTRUCTIONS, counter.tokens(projectUnits), project.isEmpty() ? 0 : 1, null),
                new Layer(Kind.CURRENT_REQUEST, counter.tokens(questionUnits), null, null),
                new Layer(Kind.RECENT_MESSAGES, counter.tokens(recentUnits), recent.size(), written(earlier)),
                new Layer(Kind.DOCUMENT_PASSAGES, counter.tokens(documentsUnits), sources.size(), passagesFound),
                new Layer(Kind.MEMORIES, counter.tokens(memoryUnits), memories.size(), memoriesAvailable),
                new Layer(Kind.SUMMARY, counter.tokens(notesUnits), summary == null ? 0 : written(earlier.subList(0, from)), null));

        List<LLMMessage> messages = new ArrayList<>();
        // One system message, because some chat formats have room for only one.
        messages.add(new LLMMessage(Role.SYSTEM, system + custom + remembered + project + notes));
        messages.addAll(recent);
        // Next to the question and apart from the system message, so that a file can't speak for the system.
        messages.add(documents.isEmpty() ? question : new LLMMessage(Role.USER, documents + question.text()));
        return new AssembledContext(
                List.copyOf(messages),
                new ContextManifest(budget.window(), layers.stream().mapToInt(Layer::tokens).sum(), budget.output(), layers),
                Prompts.GENERAL_VERSION + (assistant == null ? "" : "+" + assistant.version())
                        + (sources.isEmpty() ? "" : "+" + Prompts.SOURCES_VERSION)
                        + (tools.version() == null ? "" : "+" + tools.version()),
                systemUnits + customUnits + memoryUnits + projectUnits + documentsUnits + questionUnits + recentUnits + notesUnits,
                sources);
    }

    private static int written(List<LLMMessage> messages) {
        return (int) messages.stream().filter(m -> !m.text().isBlank()).count();
    }
}
