package in.codefarm.ai.context.service;

import in.codefarm.ai.context.entity.SummaryEntity;
import in.codefarm.ai.context.repository.SummaryRepository;
import in.codefarm.ai.conversation.Conversations.HistoryMessage;
import in.codefarm.ai.conversation.MessageRole;
import in.codefarm.ai.llm.Cancellation;
import in.codefarm.ai.llm.LLMEvent;
import in.codefarm.ai.llm.LLMGateway;
import in.codefarm.ai.llm.LLMMessage;
import in.codefarm.ai.llm.LLMRequest;
import in.codefarm.ai.llm.Model;
import in.codefarm.ai.llm.ModelCapability;
import java.util.ArrayList;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

/** Has the model write down what a chat was about, before its oldest messages no longer fit. */
@Component
class Summarizer {

    private static final Logger log = LoggerFactory.getLogger(Summarizer.class);

    /** Some models think even when asked not to, and that counts as output. */
    private static final int THINKING_TOKENS = 1500;

    private final LLMGateway gateway;
    private final SummaryRepository summaries;

    Summarizer(LLMGateway gateway, SummaryRepository summaries) {
        this.gateway = gateway;
        this.summaries = summaries;
    }

    /**
     * Continues the newest summary until the messages after it take at most {@code keepTokens}. Each
     * step is saved, so work that is cancelled isn't lost. The caller must hold the model.
     *
     * @param branch complete turns only, so it ends with an answer
     */
    void summarize(List<HistoryMessage> branch, Model model, TokenBudget budget, TokenCounter counter, int keepTokens, Cancellation cancellation) {
        List<ContextAssembler.Summary> known = Summaries.onBranch(summaries.findAll(branch.getFirst().conversationId()), branch);
        ContextAssembler.Summary newest = known.isEmpty() ? null : known.getLast();
        int covered = newest == null ? 0 : newest.covered();
        String text = newest == null ? "" : newest.text();
        int end = keepFrom(branch, covered, counter, keepTokens);

        while (covered < end && !cancellation.isCancelled()) {
            int output = budget.summary();
            int room = budget.window() - output - (model.can(ModelCapability.THINKING) ? THINKING_TOKENS : 0)
                    - budget.summary() - (budget.window() - budget.output() - budget.prompt()) - counter.tokens(Prompts.SUMMARY) - 200;
            StringBuilder part = new StringBuilder();
            int next = covered;
            int used = 0;
            while (next < end) {
                int turnEnd = endOfTurn(branch, next);
                String turn = transcript(
                        branch.subList(next, turnEnd), counter, Math.min(budget.summary() / 2, room / (turnEnd - next) - 20));
                int tokens = counter.tokens(turn);
                if (next > covered && used + tokens > room) {
                    break;
                }
                part.append(turn);
                used += tokens;
                next = turnEnd;
            }
            String written = ask(model, budget, counter, text, part.toString(), output, cancellation);
            if (cancellation.isCancelled()) {
                return;
            }
            if (written.isBlank()) {
                throw new IllegalStateException("The model returned no summary");
            }
            text = written;
            covered = next;
            summaries.save(new SummaryEntity(branch.get(covered - 1).id(), text), model.id(), Prompts.SUMMARY_VERSION);
            log.info("Summarized {} of {} messages with {}", covered, branch.size(), model.id());
        }
    }

    private String ask(
            Model model, TokenBudget budget, TokenCounter counter, String earlier, String part, int output, Cancellation cancellation) {
        // Replaced in one pass over our own text, so that nothing in the chat can be taken for a placeholder.
        String[] parts = Prompts.SUMMARY.split("\\{conversation}|\\{earlier}");
        String prompt = parts[0]
                + part + parts[1]
                + (earlier.isEmpty() ? "" : "<notes_so_far>\n" + earlier + "\n</notes_so_far>\n\n")
                // About 0.6 words per token, with some room so that the model can finish.
                + parts[2].replace("%d", String.valueOf(budget.summary() / 2));
        StringBuilder reply = new StringBuilder();
        gateway.stream(
                new LLMRequest(model, List.of(new LLMMessage(LLMMessage.Role.USER, prompt)),
                        output + (model.can(ModelCapability.THINKING) ? THINKING_TOKENS : 0), false),
                cancellation,
                event -> {
                    if (event instanceof LLMEvent.ContentDelta(String text)) {
                        reply.append(text);
                    }
                });
        int limit = budget.summary() - counter.tokens(Prompts.earlierConversation("")) - 1;
        return counter.shorten(reply.toString().strip(), limit);
    }

    /** Where the newest whole turns begin that together take at most {@code keepTokens}. */
    private static int keepFrom(List<HistoryMessage> branch, int covered, TokenCounter counter, int keepTokens) {
        List<Integer> starts = new ArrayList<>();
        for (int i = covered; i < branch.size(); i = endOfTurn(branch, i)) {
            starts.add(i);
        }
        int from = branch.size();
        double units = 0;
        for (int start : starts.reversed()) {
            units += branch.subList(start, from).stream()
                    .mapToDouble(m -> TokenCounter.UNITS_PER_MESSAGE + TokenCounter.units(m.text()))
                    .sum();
            if (counter.tokens(units) > keepTokens) {
                break;
            }
            from = start;
        }
        return from;
    }

    private static int endOfTurn(List<HistoryMessage> branch, int start) {
        int i = start;
        while (i < branch.size() && branch.get(i).role() != MessageRole.ASSISTANT) {
            i++;
        }
        return Math.min(i + 1, branch.size());
    }

    /**
     * Long texts lose their middle. Otherwise one pasted document outweighs everything the user said
     * about themselves, and the model needs minutes to read it.
     */
    private static String transcript(List<HistoryMessage> turn, TokenCounter counter, int tokensPerMessage) {
        StringBuilder text = new StringBuilder();
        for (HistoryMessage message : turn) {
            if (!message.text().isBlank()) {
                text.append(message.role() == MessageRole.USER ? "User: " : "Assistant: ")
                        .append(counter.shorten(message.text(), tokensPerMessage))
                        .append("\n\n");
            }
        }
        return text.toString();
    }
}
