package in.codefarm.ai.context.service;

import static org.assertj.core.api.Assertions.assertThat;

import in.codefarm.ai.context.AssembledContext;
import in.codefarm.ai.context.ContextManifest.Kind;
import in.codefarm.ai.context.ContextManifest.Layer;
import in.codefarm.ai.context.service.ContextAssembler.Summary;
import in.codefarm.ai.llm.LLMMessage;
import in.codefarm.ai.llm.LLMMessage.Role;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;

class ContextAssemblerTest {

    private static final TokenBudget BUDGET = new TokenBudget(2300, 200, 2000, 300, 1000, 500, 500, 100);

    /** About 220 tokens each, so some six of them fit. */
    private static List<LLMMessage> messages(int count) {
        List<LLMMessage> messages = new ArrayList<>();
        for (int i = 0; i < count; i++) {
            messages.add(new LLMMessage(i % 2 == 0 ? Role.USER : Role.ASSISTANT, "M" + i + " " + "word ".repeat(240)));
        }
        return messages;
    }

    private static ContextAssembler assembler(List<LLMMessage> earlier, String instructions, String question) {
        return new ContextAssembler(BUDGET, new TokenCounter(1), instructions, earlier, new LLMMessage(Role.USER, question));
    }

    private static Layer layer(AssembledContext context, Kind kind) {
        return context.manifest().layers().stream().filter(l -> l.kind() == kind).findFirst().orElseThrow();
    }

    @Test
    void aShortChatIsSentWhole_evenIfThereIsASummary() {
        AssembledContext context = assembler(messages(4), "", "Why?").assemble(List.of(new Summary(2, "Notes"))).orElseThrow();
        assertThat(context.messages()).hasSize(6);
        assertThat(context.messages().getFirst().text()).isEqualTo(Prompts.GENERAL);
        assertThat(layer(context, Kind.SUMMARY)).isEqualTo(new Layer(Kind.SUMMARY, 0, 0, null));
        assertThat(layer(context, Kind.RECENT_MESSAGES).available()).isEqualTo(4);
    }

    @Test
    void messagesAreLeftOutOnlyIfASummaryCoversThem() {
        ContextAssembler assembler = assembler(messages(12), "", "Why?");
        assertThat(assembler.assemble(List.of())).isEmpty();
        assertThat(assembler.assemble(List.of(new Summary(2, "Too little")))).isEmpty();

        AssembledContext context = assembler.assemble(
                List.of(new Summary(10, "Most"), new Summary(8, "Enough"), new Summary(2, "Too little"))).orElseThrow();
        assertThat(context.messages().getFirst().text()).contains("Enough").doesNotContain("Most");
        assertThat(context.messages()).extracting(m -> m.text().split(" ")[0]).containsSequence("M8", "M9", "M10", "M11", "Why?");
        assertThat(layer(context, Kind.RECENT_MESSAGES)).extracting(Layer::included, Layer::available).containsExactly(4, 12);
        assertThat(layer(context, Kind.SUMMARY).included()).isEqualTo(8);
    }

    @Test
    void theLayersAddUp_andTheSameInputGivesTheSamePrompt() {
        ContextAssembler assembler = assembler(messages(12), "Be brief", "Why?");
        AssembledContext context = assembler.assemble(List.of(new Summary(8, "Notes"))).orElseThrow();
        assertThat(context.manifest().layers().stream().mapToInt(Layer::tokens).sum())
                .isEqualTo(context.manifest().estimatedPromptTokens())
                .isLessThanOrEqualTo(BUDGET.prompt());
        assertThat(assembler.assemble(List.of(new Summary(8, "Notes")))).contains(context);
        assertThat(context.messages().getFirst().text()).contains("<instructions>\nBe brief\n</instructions>");
    }

    @Test
    void answersThatFailedAreNotSent() {
        List<LLMMessage> earlier = new ArrayList<>(messages(4));
        earlier.set(1, new LLMMessage(Role.ASSISTANT, ""));
        AssembledContext context = assembler(earlier, "", "Why?").assemble(List.of()).orElseThrow();
        assertThat(context.messages()).hasSize(5);
        assertThat(layer(context, Kind.RECENT_MESSAGES)).extracting(Layer::included, Layer::available).containsExactly(3, 3);
    }

    @Test
    void withoutASummaryTheNewestMessagesAreKept_startingWithAQuestion() {
        AssembledContext context = assembler(messages(12), "", "Why?").assembleWithoutOldest();
        assertThat(context.manifest().estimatedPromptTokens()).isLessThanOrEqualTo(BUDGET.prompt());
        assertThat(context.messages().get(1).role()).isEqualTo(Role.USER);
        assertThat(context.messages().get(context.messages().size() - 2).text()).startsWith("M11");
        assertThat(context.messages().size()).isGreaterThan(5);
    }

    @Test
    void aQuestionMustFitNextToASummary() {
        assertThat(assembler(messages(12), "", "word ".repeat(1500)).questionFits()).isTrue();
        assertThat(assembler(List.of(), "", "word ".repeat(1900)).questionFits()).isFalse();
        assertThat(assembler(List.of(), "word ".repeat(400), "word ".repeat(1500)).questionFits()).isFalse();
    }

    @Test
    void budgetsScaleWithTheWindow() {
        ContextProperties defaults = new ContextProperties(0.03, 0.1, 0.5, 0.25, 0.25, 8, 4, 0.03, 5);
        var small = new in.codefarm.ai.llm.Model("m", "M", "m", java.util.Set.of(), 8192, 1024, "10m", false);
        var large = new in.codefarm.ai.llm.Model("m", "M", "m", java.util.Set.of(), 16_384, 2048, "10m", false);
        assertThat(defaults.budgetFor(large)).isEqualTo(new TokenBudget(16_384, 2048, 13_845, 1638, 6922, 3461, 4096, 491));
        assertThat(defaults.budgetFor(small).summary()).isEqualTo(819);
    }

    @Test
    void memoriesFollowTheCustomInstructions_andAreCounted() {
        AssembledContext context = assembler(List.of(), "Be brief", "When should I release?")
                .withMemories(List.of("Deploys on Fridays."), 7)
                .assemble(List.of())
                .orElseThrow();
        String system = context.messages().getFirst().text();
        assertThat(system).contains("<memories>\n- Deploys on Fridays.\n</memories>");
        assertThat(system.indexOf("<memories>")).isGreaterThan(system.indexOf("Be brief"));
        Layer memories = layer(context, Kind.MEMORIES);
        assertThat(memories.included()).isEqualTo(1);
        assertThat(memories.available()).isEqualTo(7);
        assertThat(memories.tokens()).isPositive();
        assertThat(context.manifest().layers().stream().mapToInt(Layer::tokens).sum()).isEqualTo(context.manifest().estimatedPromptTokens());
    }

    @Test
    void withoutMemoriesThereIsNoBlock() {
        AssembledContext context = assembler(List.of(), "", "Hi").assemble(List.of()).orElseThrow();
        assertThat(context.messages().getFirst().text()).doesNotContain("<memories>");
        assertThat(layer(context, Kind.MEMORIES)).isEqualTo(new Layer(Kind.MEMORIES, 0, 0, 0));
    }
}
