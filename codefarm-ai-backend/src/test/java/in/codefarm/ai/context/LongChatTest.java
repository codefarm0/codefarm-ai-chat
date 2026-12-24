package in.codefarm.ai.context;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.BDDMockito.willAnswer;

import in.codefarm.ai.jobs.service.JobWorker;
import in.codefarm.ai.llm.Cancellation;
import in.codefarm.ai.llm.FinishReason;
import in.codefarm.ai.llm.LLMEvent;
import in.codefarm.ai.llm.LLMGateway;
import in.codefarm.ai.llm.LLMMessage;
import in.codefarm.ai.llm.LLMRequest;
import in.codefarm.ai.support.Browser;
import in.codefarm.ai.support.PostgresTest;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;
import java.util.regex.Pattern;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.assertj.MockMvcTester;

/** Chats that outgrow the context window, with a model that counts tokens in its own way. */
@PostgresTest
class LongChatTest {

    private static final Pattern FACT = Pattern.compile("FACT-\\w+");
    /** About 1,000 tokens. */
    private static final String FILLER = " word".repeat(1000);

    @Autowired MockMvcTester mvc;
    @Autowired JdbcClient jdbc;
    @Autowired JobWorker jobs;
    @MockitoBean LLMGateway gateway;

    private final List<LLMRequest> answers = new CopyOnWriteArrayList<>();
    private final List<LLMRequest> summaries = new CopyOnWriteArrayList<>();
    private Consumer<Cancellation> beforeSummary = cancellation -> {};
    private double tokensPerWord = 1;
    private Browser browser;
    private String chat;

    @BeforeEach
    void setUp() {
        jdbc.sql("DELETE FROM jobs").update();
        jdbc.sql("DELETE FROM token_ratios").update();
        browser = Browser.signedIn(mvc);
        chat = browser.post("/conversations", "{\"title\":\"Long\"}").expect(201, "Conversation").at("$.id");
        willAnswer(call -> {
            play(call.getArgument(0), call.getArgument(1), call.getArgument(2));
            return null;
        }).given(gateway).stream(any(), any(), any());
    }

    private void play(LLMRequest request, Cancellation cancellation, Consumer<LLMEvent> out) {
        int tokens = count(request);
        if (tokens + request.maxOutputTokens() > request.model().contextWindow()) {
            throw new IllegalStateException("The prompt and the answer don't fit: " + tokens);
        }
        if (request.messages().getLast().text().startsWith("Below is the older part")) {
            summaries.add(request);
            beforeSummary.accept(cancellation);
            if (cancellation.isCancelled()) {
                return;
            }
            out.accept(new LLMEvent.ContentDelta("- " + String.join("\n- ", facts(request))));
        } else {
            answers.add(request);
            out.accept(new LLMEvent.ContentDelta("Noted." + FILLER.substring(0, 2000)));
        }
        out.accept(new LLMEvent.Finished(FinishReason.STOP, tokens, 3));
    }

    private int count(LLMRequest request) {
        // Like Ollama, it counts the tools it was offered too.
        int words = request.messages().stream().mapToInt(m -> m.text().split("\\s+").length + 5).sum()
                // JSON is about three characters a token.
                + request.tools().stream().mapToInt(t -> (t.description().length() + t.inputSchema().length()) / 3 + 10).sum();
        return (int) (tokensPerWord * words);
    }

    private static TreeSet<String> facts(LLMRequest request) {
        TreeSet<String> facts = new TreeSet<>();
        request.messages().stream().map(LLMMessage::text).forEach(text -> FACT.matcher(text).results().forEach(m -> facts.add(m.group())));
        return facts;
    }

    private static String body(String text) {
        return "{\"clientMessageId\":\"%s\",\"text\":\"%s\"}".formatted(UUID.randomUUID(), text);
    }

    /** Returns the finished generation. */
    private Browser.Reply finish(String generation) {
        browser.get("/generations/" + generation + "/events", Map.of());
        return browser.get("/generations/" + generation).expect(200, "Generation");
    }

    private Browser.Reply ask(String text) {
        return finish(browser.post("/conversations/" + chat + "/messages", body(text)).expect(202, "SendMessageAccepted").at("$.generationId"));
    }

    private void runJobs() {
        while (jobs.runNext()) {}
    }

    private List<String> ids() {
        return browser.get("/conversations/" + chat + "/messages").expect(200, "MessageThread").at("$.messages[*].id");
    }

    private long savedSummaries() {
        return jdbc.sql("SELECT count(*) FROM conversation_summaries WHERE conversation_id = :id")
                .param("id", UUID.fromString(chat)).query(Long.class).single();
    }

    private static int included(Browser.Reply generation, String kind) {
        return generation.<List<Integer>>at("$.contextManifest.layers[?(@.kind=='" + kind + "')].included").getFirst();
    }

    private static void assertFits(Browser.Reply generation) {
        assertThat(generation.<String>at("$.status")).isEqualTo("completed");
        assertThat(generation.<String>at("$.truncation")).isEqualTo("none");
        assertThat(generation.<String>at("$.promptVersion")).isEqualTo("system/general@v1+tools@v1");
        int estimate = generation.at("$.contextManifest.estimatedPromptTokens");
        assertThat(generation.<List<Integer>>at("$.contextManifest.layers[*].tokens").stream().mapToInt(i -> i).sum()).isEqualTo(estimate);
        assertThat(estimate).isLessThanOrEqualTo(16_384 - 2048);
    }

    @Test
    void anEarlyFactSurvivesALongChat() {
        ask("My project is called FACT-1");
        for (int i = 0; i < 30; i++) {
            int written = summaries.size();
            assertFits(ask("Question " + i + FILLER));
            assertThat(summaries).as("nobody waits for a summary").hasSize(written);
            runJobs();
        }
        Browser.Reply last = ask("What is my project called?");
        assertFits(last);
        assertThat(facts(answers.getLast())).containsExactly("FACT-1");
        assertThat(answers.getLast().messages()).extracting(LLMMessage::text).doesNotContain("My project is called FACT-1");
        assertThat(included(last, "summary")).isPositive();
        assertThat(included(last, "summary") + included(last, "recent_messages")).isGreaterThanOrEqualTo(62);
        assertThat(summaries).as("later summaries continue earlier ones").hasSizeGreaterThan(1);
        assertThat(summaries.getLast().messages().getFirst().text()).contains("<notes_so_far>");
        assertThat(summaries).allSatisfy(request -> assertThat(request.thinking()).isFalse());
    }

    @Test
    void aSummaryThatIsNotReadyIsWrittenBeforeTheAnswer() {
        ask("My project is called FACT-1");
        for (int i = 0; i < 12; i++) {
            assertFits(ask("Question " + i + FILLER));
        }
        assertThat(summaries).isNotEmpty();
        assertThat(facts(answers.getLast())).containsExactly("FACT-1");
    }

    @Test
    void eachBranchHasItsOwnSummary() {
        ask("My project is called FACT-A");
        ask("The port is FACT-B");
        for (int i = 0; i < 10; i++) {
            ask("Question " + i + FILLER);
            runJobs();
        }
        List<String> original = ids();
        assertThat(savedSummaries()).isPositive();

        finish(browser.post("/messages/" + original.get(2) + "/edit", body("The port is FACT-C")).expect(202, "SendMessageAccepted").at("$.generationId"));
        assertThat(facts(answers.getLast())).containsExactly("FACT-A", "FACT-C");
        for (int i = 0; i < 10; i++) {
            ask("Other question " + i + FILLER);
            runJobs();
        }
        Browser.Reply edited = ask("Which port?");
        assertThat(included(edited, "summary")).isPositive();
        assertThat(facts(answers.getLast())).containsExactly("FACT-A", "FACT-C");

        browser.put("/conversations/" + chat + "/active-leaf", "{\"messageId\":\"%s\"}".formatted(original.getLast())).expect(200, "MessageThread");
        Browser.Reply back = ask("Which port?");
        assertThat(included(back, "summary")).isPositive();
        assertThat(facts(answers.getLast())).containsExactly("FACT-A", "FACT-B");
    }

    @Test
    void withoutASummaryTheChatGoesOn() {
        beforeSummary = cancellation -> {
            throw new IllegalStateException("The model is confused");
        };
        ask("My project is called FACT-1");
        for (int i = 0; i < 12; i++) {
            assertFits(ask("Question " + i + FILLER));
        }
        runJobs();
        assertThat(savedSummaries()).isZero();
        assertThat(facts(answers.getLast())).isEmpty();
        assertThat(answers.getLast().messages().getLast().text()).startsWith("Question 11");
        assertThat(answers.getLast().messages().size()).isGreaterThan(5);
    }

    @Test
    void anAnswerCanBeStoppedWhileItsSummaryIsWritten() throws Exception {
        CountDownLatch started = new CountDownLatch(1);
        beforeSummary = cancellation -> {
            CountDownLatch cancelled = new CountDownLatch(1);
            cancellation.onCancel(cancelled::countDown);
            started.countDown();
            try {
                assertThat(cancelled.await(5, TimeUnit.SECONDS)).isTrue();
            } catch (InterruptedException e) {
                throw new IllegalStateException(e);
            }
        };
        String generation = null;
        for (int i = 0; i < 20 && generation == null; i++) {
            String next = browser.post("/conversations/" + chat + "/messages", body("Question " + i + FILLER)).at("$.generationId");
            while (started.getCount() > 0 && Set.of("queued", "running").contains(browser.get("/generations/" + next).<String>at("$.status"))) {
                Thread.sleep(5);
            }
            generation = started.getCount() == 0 ? next : null;
        }
        browser.post("/generations/" + generation + "/cancel", null).expect(202, "Generation");
        assertThat(finish(generation).<String>at("$.status")).isEqualTo("cancelled");
        assertThat(browser.get("/generations/" + generation).<Object>at("$.contextManifest")).isNull();
        assertThat(savedSummaries()).isZero();

        beforeSummary = cancellation -> {};
        assertFits(ask("Go on"));
    }

    @Test
    void estimatesLearnFromTheModelsCounts() {
        double first = error(ask("Hi" + FILLER));
        for (int i = 0; i < 8; i++) {
            ask("Question " + i + FILLER);
        }
        double later = error(ask("And now?" + FILLER));
        assertThat(first).as("too high for a model nobody has used").isGreaterThan(0.1);
        assertThat(later).isLessThan(first);

        // A model that needs more tokens is corrected at once.
        tokensPerWord = 1.4;
        jdbc.sql("DELETE FROM token_ratios").update();
        chat = browser.post("/conversations", "{}").expect(201, "Conversation").at("$.id");
        double low = error(ask("Hi" + FILLER));
        for (int i = 0; i < 4; i++) {
            ask("Question " + i + FILLER);
        }
        assertThat(low).isNegative();
        assertThat(error(ask("And now?" + FILLER))).isCloseTo(0, within(0.03));
    }

    /** How much too high the estimate was, as a share of the real count. */
    private static double error(Browser.Reply generation) {
        int estimate = generation.at("$.contextManifest.estimatedPromptTokens");
        int counted = generation.at("$.usage.promptTokens");
        return (double) (estimate - counted) / counted;
    }
}
