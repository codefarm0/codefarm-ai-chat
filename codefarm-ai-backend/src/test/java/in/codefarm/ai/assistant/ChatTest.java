package in.codefarm.ai.assistant;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.BDDMockito.willAnswer;

import com.jayway.jsonpath.JsonPath;
import in.codefarm.ai.assistant.service.GenerationRecoveryTrigger;
import in.codefarm.ai.common.ApiException;
import in.codefarm.ai.common.ErrorCode;
import in.codefarm.ai.contract.OpenApiContract;
import in.codefarm.ai.llm.Cancellation;
import in.codefarm.ai.llm.FinishReason;
import in.codefarm.ai.llm.LLMEvent;
import in.codefarm.ai.llm.LLMGateway;
import in.codefarm.ai.llm.LLMMessage;
import in.codefarm.ai.llm.LLMRequest;
import in.codefarm.ai.support.Browser;
import in.codefarm.ai.support.PostgresTest;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.context.ApplicationContext;
import org.springframework.http.HttpMethod;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;

@PostgresTest
class ChatTest {

    private static final LLMEvent.Finished DONE = new LLMEvent.Finished(FinishReason.STOP, 12, 3);

    interface Script {
        void play(Consumer<LLMEvent> out, Cancellation cancellation) throws Exception;
    }

    record Event(long id, String name, String data) {}

    @Autowired MockMvcTester mvc;
    @Autowired JdbcClient jdbc;
    @Autowired ApplicationContext context;
    @Autowired @Qualifier("requestMappingHandlerMapping") RequestMappingHandlerMapping mappings;
    @MockitoBean LLMGateway gateway;

    private final List<LLMRequest> requests = new CopyOnWriteArrayList<>();
    private Browser browser;
    private String chat;

    @BeforeEach
    void setUp() {
        browser = Browser.signedIn(mvc);
        chat = newChat("{}");
        model((out, cancellation) -> {
            out.accept(new LLMEvent.ContentDelta("Hello "));
            out.accept(new LLMEvent.ContentDelta("there"));
            out.accept(DONE);
        });
    }

    private void model(Script script) {
        willAnswer(call -> {
            requests.add(call.getArgument(0));
            script.play(call.getArgument(2), call.getArgument(1));
            return null;
        }).given(gateway).stream(any(), any(), any());
    }

    private String newChat(String json) {
        return browser.post("/conversations", json).expect(201, "Conversation").at("$.id");
    }

    private static String message(UUID clientId, String text) {
        return "{\"clientMessageId\":\"%s\",\"text\":\"%s\"}".formatted(clientId, text);
    }

    private Browser.Reply send(String json) {
        return browser.post("/conversations/" + chat + "/messages", json);
    }

    private Browser.Reply send(UUID clientId, String text) {
        return send(message(clientId, text)).expect(202, "SendMessageAccepted");
    }

    /** Sends, and returns the generation id once the answer has ended. */
    private String ask(String text) {
        String generation = send(UUID.randomUUID(), text).at("$.generationId");
        events(generation, "", Map.of());
        return generation;
    }

    /** Reads the stream to its end, and checks every event against the contract. */
    private List<Event> events(String generation, String query, Map<String, String> headers) {
        Browser.Reply reply = browser.get("/generations/" + generation + "/events" + query, headers);
        assertThat(reply.status()).isEqualTo(200);
        assertThat(reply.response().getContentType()).startsWith("text/event-stream");
        List<Event> events = new ArrayList<>();
        for (String block : reply.body().split("\n\n")) {
            if (!block.startsWith("id: ")) {
                continue;
            }
            String[] lines = block.split("\n");
            Event event = new Event(Long.parseLong(lines[0].substring(4)), lines[1].substring(7), lines[2].substring(6));
            OpenApiContract.assertMatches("SseEventPayloads/properties/" + event.name(), event.data());
            events.add(event);
        }
        return events;
    }

    private Browser.Reply thread() {
        return browser.get("/conversations/" + chat + "/messages").expect(200, "MessageThread");
    }

    @Test
    void anAnswerStreamsAndIsSaved() {
        Browser.Reply sent = send(UUID.randomUUID(), "Explain consumer groups in Kafka to me please");
        String generation = sent.at("$.generationId");
        assertThat(events(generation, "", Map.of())).extracting(Event::id, Event::name).containsExactly(
                tuple(1L, "generation_queued"),
                tuple(2L, "generation_started"),
                tuple(3L, "content_delta"),
                tuple(4L, "content_delta"),
                tuple(5L, "usage"),
                tuple(6L, "generation_completed"));

        Browser.Reply thread = thread();
        assertThat(thread.<List<String>>at("$.messages[*].role")).containsExactly("user", "assistant");
        assertThat(thread.<List<String>>at("$.messages[*].id"))
                .containsExactly(sent.at("$.userMessageId"), sent.at("$.assistantMessageId"));
        assertThat(thread.<String>at("$.messages[1].content[0].text")).isEqualTo("Hello there");
        assertThat(thread.<String>at("$.messages[1].status")).isEqualTo("complete");

        Browser.Reply saved = browser.get("/generations/" + generation).expect(200, "Generation");
        assertThat(saved.<String>at("$.status")).isEqualTo("completed");
        assertThat(saved.<Integer>at("$.usage.promptTokens")).isEqualTo(12);

        Browser.Reply list = browser.get("/conversations").expect(200, "ConversationPage");
        assertThat(list.<String>at("$.items[0].title")).isEqualTo("Explain consumer groups in Kafka to");
        assertThat(list.<String>at("$.items[0].preview")).isEqualTo("Hello there");
        assertThat(list.<String>at("$.items[0].activeGenerationId")).isNull();
    }

    @Test
    void usageIsTheSameLiveAndStored() {
        String generation = send(UUID.randomUUID(), "Hi").at("$.generationId");
        String live = events(generation, "", Map.of()).get(4).data();
        Map<String, Object> stored = browser.get("/generations/" + generation).at("$.usage");
        Map<String, Object> event = new HashMap<>(JsonPath.<Map<String, Object>>read(live, "$"));
        event.remove("v");
        assertThat(stored).isEqualTo(event);
    }

    @Test
    void aClientContinuesWhereItStopped() {
        String generation = ask("Hi");
        assertThat(events(generation, "?lastEventId=3", Map.of())).extracting(Event::id).containsExactly(4L, 5L, 6L);
        assertThat(events(generation, "?lastEventId=1", Map.of("Last-Event-ID", "5"))).extracting(Event::id).containsExactly(6L);
        assertThat(events(generation, "?lastEventId=6", Map.of())).isEmpty();
        assertThat(events(generation, "?lastEventId=999", Map.of())).isEmpty();
    }

    @Test
    void reasoningIsKeptApart_andNotSentBackToTheModel() {
        model((out, cancellation) -> {
            out.accept(new LLMEvent.ThinkingDelta("Hmm, "));
            out.accept(new LLMEvent.ThinkingDelta("let me see"));
            out.accept(new LLMEvent.ContentDelta("42"));
            out.accept(DONE);
        });
        ask("What is the answer?");
        ask("Are you sure?");
        Browser.Reply thread = thread();
        assertThat(thread.<List<String>>at("$.messages[1].content[*].type")).containsExactly("reasoning", "text");
        assertThat(thread.<String>at("$.messages[1].content[0].text")).isEqualTo("Hmm, let me see");
        assertThat(requests.getLast().messages()).extracting(LLMMessage::text)
                .containsExactly("What is the answer?", "42", "Are you sure?");
    }

    @Test
    void aRepeatedSendReturnsTheFirstResult_evenWhileAnswering() {
        CountDownLatch release = new CountDownLatch(1);
        model((out, cancellation) -> {
            release.await(10, TimeUnit.SECONDS);
            out.accept(DONE);
        });
        UUID clientId = UUID.randomUUID();
        Browser.Reply first = send(clientId, "Once");
        assertThat(send(clientId, "Once").body()).isEqualTo(first.body());
        release.countDown();
        events(first.at("$.generationId"), "", Map.of());
        assertThat(send(clientId, "Once").body()).isEqualTo(first.body());
        assertThat(thread().<List<?>>at("$.messages")).hasSize(2);
        assertThat(requests).hasSize(1);
    }

    @Test
    void simultaneousSendsCreateOneMessage() throws Exception {
        UUID clientId = UUID.randomUUID();
        List<Callable<Browser.Reply>> clicks = Collections.nCopies(8, () -> send(message(clientId, "Once")));
        try (var threads = Executors.newFixedThreadPool(8)) {
            var results = new HashSet<String>();
            for (var reply : threads.invokeAll(clicks)) {
                results.add(reply.get().expect(202, "SendMessageAccepted").body());
            }
            assertThat(results).hasSize(1);
        }
        assertThat(thread().<List<?>>at("$.messages")).hasSize(2);
        assertThat(jdbc.sql("SELECT count(*) FROM messages WHERE conversation_id = ?").param(UUID.fromString(chat)).query(Integer.class).single())
                .isEqualTo(2);
    }

    @Test
    void oneAnswerAtATimePerChat() {
        CountDownLatch release = new CountDownLatch(1);
        model((out, cancellation) -> {
            out.accept(new LLMEvent.ContentDelta("Slow"));
            release.await(10, TimeUnit.SECONDS);
            out.accept(DONE);
        });
        String generation = send(UUID.randomUUID(), "First").at("$.generationId");
        send(message(UUID.randomUUID(), "Second")).expectProblem(409, "GENERATION_ACTIVE");
        assertThat(browser.get("/conversations/" + chat).expect(200, "Conversation").<String>at("$.activeGenerationId")).isEqualTo(generation);
        release.countDown();
        events(generation, "", Map.of());
        send(UUID.randomUUID(), "Second");
    }

    @Test
    void aFailureKeepsThePartialAnswer_andFreesTheChat() {
        model((out, cancellation) -> {
            out.accept(new LLMEvent.ContentDelta("Half an ans"));
            throw new ApiException(ErrorCode.MODEL_UNAVAILABLE, "The model stopped answering.");
        });
        String generation = send(UUID.randomUUID(), "Hi").at("$.generationId");
        Event last = events(generation, "", Map.of()).getLast();
        assertThat(last.name()).isEqualTo("generation_failed");
        assertThat(last.data()).contains("MODEL_UNAVAILABLE", "The model stopped answering.");
        Browser.Reply thread = thread();
        assertThat(thread.<String>at("$.messages[1].status")).isEqualTo("failed");
        assertThat(thread.<String>at("$.messages[1].content[0].text")).isEqualTo("Half an ans");
        assertThat(browser.get("/generations/" + generation).expect(200, "Generation").<String>at("$.errorCode"))
                .isEqualTo("MODEL_UNAVAILABLE");

        model((out, cancellation) -> {
            throw new IllegalStateException("secret detail");
        });
        String crashed = send(UUID.randomUUID(), "Again").at("$.generationId");
        assertThat(events(crashed, "", Map.of()).getLast().data()).contains("INTERNAL").doesNotContain("secret");

        model((out, cancellation) -> {});
        String unfinished = send(UUID.randomUUID(), "And again").at("$.generationId");
        assertThat(events(unfinished, "", Map.of()).getLast().name()).isEqualTo("generation_failed");
    }

    /** Answers with one word, then waits for a cancel. */
    private static void sayOneWordThenWait(Consumer<LLMEvent> out, Cancellation cancellation) throws InterruptedException {
        out.accept(new LLMEvent.ContentDelta("Partial"));
        CountDownLatch cancelled = new CountDownLatch(1);
        cancellation.onCancel(cancelled::countDown);
        assertThat(cancelled.await(10, TimeUnit.SECONDS)).isTrue();
    }

    private void awaitStarted(String generation) throws InterruptedException {
        for (int i = 0; i < 500; i++) {
            if (browser.get("/generations/" + generation).<String>at("$.status").equals("running")) {
                return;
            }
            Thread.sleep(10);
        }
        throw new AssertionError("Not started");
    }

    @Test
    void stoppingKeepsThePartialAnswer_andFreesTheChat() throws Exception {
        model(ChatTest::sayOneWordThenWait);
        String generation = send(UUID.randomUUID(), "Hi").at("$.generationId");
        awaitStarted(generation);
        browser.post("/generations/" + generation + "/cancel", null).expect(202, "Generation");

        assertThat(events(generation, "", Map.of()).getLast().name()).isEqualTo("generation_cancelled");
        assertThat(thread().<String>at("$.messages[1].status")).isEqualTo("cancelled");
        assertThat(thread().<String>at("$.messages[1].content[0].text")).isEqualTo("Partial");
        assertThat(browser.get("/generations/" + generation).expect(200, "Generation").<String>at("$.status")).isEqualTo("cancelled");
        browser.post("/generations/" + generation + "/cancel", null).expectProblem(409, "GENERATION_ENDED");
        send(UUID.randomUUID(), "Go on");
        browser.post("/generations/" + browser.get("/conversations/" + chat).<String>at("$.activeGenerationId") + "/cancel", null);
    }

    @Test
    void retryAddsASecondAnswer_andKeepsTheFirst() {
        model((out, cancellation) -> {
            throw new ApiException(ErrorCode.MODEL_UNAVAILABLE, "Can't reach the model.");
        });
        ask("Hi");
        Browser.Reply failed = thread();
        model((out, cancellation) -> {
            out.accept(new LLMEvent.ContentDelta("Now it works"));
            out.accept(DONE);
        });
        String failedAnswer = failed.at("$.messages[1].id");
        Browser.Reply retried = browser.post("/messages/" + failedAnswer + "/regenerate", null).expect(202, "SendMessageAccepted");
        events(retried.at("$.generationId"), "", Map.of());

        Browser.Reply thread = thread();
        assertThat(thread.<List<?>>at("$.messages")).hasSize(2);
        assertThat(retried.<String>at("$.userMessageId")).isEqualTo(thread.at("$.messages[0].id"));
        assertThat(thread.<String>at("$.messages[1].content[0].text")).isEqualTo("Now it works");
        assertThat(thread.<List<String>>at("$.messages[1].siblings.ids")).containsExactly(failedAnswer, retried.at("$.assistantMessageId"));
        assertThat(requests.getLast().messages()).extracting(LLMMessage::text).containsExactly("Hi");
    }

    @Test
    void regeneratingUsesTheSameModel_unlessAnotherIsChosen() {
        String generation = send("{\"clientMessageId\":\"%s\",\"text\":\"Hi\",\"modelId\":\"mistral\"}".formatted(UUID.randomUUID()))
                .expect(202, "SendMessageAccepted").at("$.generationId");
        events(generation, "", Map.of());
        String path = "/messages/" + thread().<String>at("$.activeLeafMessageId") + "/regenerate";
        events(browser.post(path, "{}").at("$.generationId"), "", Map.of());
        assertThat(requests.getLast().model().id()).isEqualTo("mistral");
        String other = browser.post(path, "{\"modelId\":\"deepseek-r1\"}").expect(202, "SendMessageAccepted").at("$.generationId");
        events(other, "", Map.of());
        Browser.Reply saved = browser.get("/generations/" + other).expect(200, "Generation");
        assertThat(saved.<String>at("$.options.runtimeModel")).isEqualTo("deepseek-r1:latest");
        assertThat(saved.<Integer>at("$.options.numCtx")).isEqualTo(16384);
        assertThat(saved.<String>at("$.truncation")).isEqualTo("none");

        browser.post(path, "{\"modelId\":\"gpt\"}").expectProblem(400, "MODEL_NOT_FOUND");
        browser.post("/messages/" + thread().<String>at("$.messages[0].id") + "/regenerate", "{}").expectProblem(400, "VALIDATION_FAILED");
    }

    @Test
    void aPromptThatOllamaCutIsReported() {
        String generation = send(UUID.randomUUID(), "word ".repeat(2000).strip()).at("$.generationId");
        events(generation, "", Map.of());
        assertThat(browser.get("/generations/" + generation).expect(200, "Generation").<String>at("$.truncation")).isEqualTo("suspected");
    }

    @Test
    void answersWaitInLine_andAFullLineSavesNothing() throws Exception {
        model(ChatTest::sayOneWordThenWait);
        List<String> chats = new ArrayList<>(List.of(chat));
        List<String> running = new ArrayList<>(List.of(send(UUID.randomUUID(), "First").<String>at("$.generationId")));
        awaitStarted(running.getFirst());
        for (int i = 0; i < 4; i++) {
            chats.add(chat = newChat("{}"));
            running.add(send(UUID.randomUUID(), "Waiting").at("$.generationId"));
        }
        chat = newChat("{}");
        send(message(UUID.randomUUID(), "Too many")).expectProblem(503, "MODEL_BUSY");
        assertThat(thread().<List<?>>at("$.messages")).isEmpty();
        assertThat(requests).hasSize(1);

        // The third in line is stopped while waiting, and never reaches the model.
        for (String generation : List.of(running.get(2), running.get(0), running.get(1), running.get(3), running.get(4))) {
            if (!generation.equals(running.get(2))) {
                awaitStarted(generation);
            }
            browser.post("/generations/" + generation + "/cancel", null).expect(202, "Generation");
        }
        List<Event> last = events(running.get(4), "", Map.of());
        assertThat(last.stream().filter(e -> e.name().equals("generation_queued")).map(e -> e.data().replaceAll(".*\"position\":(\\d).*", "$1")))
                .containsExactly("4", "3", "2", "1");
        assertThat(events(running.get(2), "", Map.of())).extracting(Event::name).doesNotContain("generation_started");
        assertThat(requests).hasSize(4);
    }

    @Test
    void aShutdownSavesTheAnswerSoFar() throws Exception {
        model(ChatTest::sayOneWordThenWait);
        String generation = send(UUID.randomUUID(), "Hi").at("$.generationId");
        awaitStarted(generation);
        GenerationRecoveryTrigger.shutDown(context);
        Event last = events(generation, "", Map.of()).getLast();
        assertThat(last.data()).contains("INTERRUPTED");
        assertThat(thread().<String>at("$.messages[1].status")).isEqualTo("interrupted");
        assertThat(thread().<String>at("$.messages[1].content[0].text")).isEqualTo("Partial");
    }

    @Test
    void afterARestartUnfinishedAnswersAreInterrupted() {
        CountDownLatch release = new CountDownLatch(1);
        CountDownLatch started = new CountDownLatch(1);
        model((out, cancellation) -> {
            started.countDown();
            release.await(10, TimeUnit.SECONDS);
            out.accept(DONE);
        });
        String generation = send(UUID.randomUUID(), "Hi").at("$.generationId");
        await(started);
        GenerationRecoveryTrigger.restart(context);

        assertThat(thread().<String>at("$.messages[1].status")).isEqualTo("interrupted");
        assertThat(browser.get("/generations/" + generation).expect(200, "Generation").<String>at("$.status")).isEqualTo("interrupted");
        List<Event> events = events(generation, "?lastEventId=2", Map.of());
        assertThat(events).hasSize(1);
        assertThat(events.getFirst().data()).contains("INTERRUPTED");
        assertThat(browser.get("/conversations/" + chat).<String>at("$.activeGenerationId")).isNull();
        release.countDown();
    }

    private static void await(CountDownLatch latch) {
        try {
            assertThat(latch.await(10, TimeUnit.SECONDS)).isTrue();
        } catch (InterruptedException e) {
            throw new IllegalStateException(e);
        }
    }

    @Test
    void sendingBelowAnEarlierAnswerStartsABranch() {
        ask("One");
        String firstAnswer = thread().at("$.activeLeafMessageId");
        ask("Two");
        String branch = "{\"clientMessageId\":\"%s\",\"text\":\"Other two\",\"parentMessageId\":\"%s\"}";
        String generation = send(branch.formatted(UUID.randomUUID(), firstAnswer)).expect(202, "SendMessageAccepted").at("$.generationId");
        events(generation, "", Map.of());

        Browser.Reply thread = thread();
        assertThat(thread.<List<String>>at("$.messages[?(@.role == 'user')].content[0].text")).containsExactly("One", "Other two");
        assertThat(thread.<List<?>>at("$.messages[2].siblings.ids")).hasSize(2);
        assertThat(thread.<Integer>at("$.messages[2].siblings.index")).isEqualTo(1);
        assertThat(requests.getLast().messages()).extracting(LLMMessage::text).containsExactly("One", "Hello there", "Other two");

        String question = thread.at("$.messages[0].id");
        send(branch.formatted(UUID.randomUUID(), question)).expectProblem(400, "VALIDATION_FAILED");
        chat = newChat("{}");
        send(branch.formatted(UUID.randomUUID(), firstAnswer)).expectProblem(400, "VALIDATION_FAILED");
    }

    @Test
    void refusedSendsSaveNothing() {
        send(message(UUID.randomUUID(), "   ")).expectProblem(400, "VALIDATION_FAILED");
        send("{\"text\":\"Hi\"}").expectProblem(400, "VALIDATION_FAILED");
        send("{\"clientMessageId\":\"%s\",\"text\":\"Hi\",\"modelId\":\"gpt\"}".formatted(UUID.randomUUID()))
                .expectProblem(400, "MODEL_NOT_FOUND");
        send("{\"clientMessageId\":\"%s\",\"text\":\"Hi\",\"attachmentIds\":[\"%s\"]}".formatted(UUID.randomUUID(), UUID.randomUUID()))
                .expectProblem(400, "VALIDATION_FAILED");
        send(message(UUID.randomUUID(), "x".repeat(60_000))).expectProblem(413, "CONTEXT_TOO_LARGE");
        assertThat(thread().<List<?>>at("$.messages")).isEmpty();
        assertThat(browser.get("/conversations/" + chat).<String>at("$.title")).isEqualTo("New chat");
        assertThat(requests).isEmpty();
    }

    /** Covers every endpoint with an id in its path, so a new one is tested without anyone remembering to. */
    @Test
    void anotherUserCannotReachAnything() {
        String generation = ask("My secret");
        Browser other = Browser.signedIn(mvc);
        Map<String, String> ids = Map.of("{conversationId}", chat, "{generationId}", generation,
                "{messageId}", thread().at("$.activeLeafMessageId"));
        List<String> checked = new ArrayList<>();
        mappings.getHandlerMethods().keySet().forEach(info -> {
            for (String pattern : info.getPatternValues()) {
                if (!pattern.startsWith("/api/v1") || !pattern.contains("{")) {
                    continue;
                }
                String path = pattern.substring("/api/v1".length());
                for (var id : ids.entrySet()) {
                    path = path.replace(id.getKey(), id.getValue());
                }
                assertThat(path).as("This test has no id for a variable in the path").doesNotContain("{");
                for (var method : info.getMethodsCondition().getMethods()) {
                    Browser.Reply reply = other.send(HttpMethod.valueOf(method.name()), path,
                            method.name().equals("GET") ? null : message(UUID.randomUUID(), "Hi"), Map.of());
                    reply.expectProblem(404, "NOT_FOUND");
                    assertThat(reply.body()).doesNotContain("secret");
                    checked.add(method + " " + pattern);
                }
            }
        });
        assertThat(checked).hasSizeGreaterThanOrEqualTo(7);
        assertThat(other.get("/conversations").expect(200, "ConversationPage").<List<?>>at("$.items")).isEmpty();
        assertThat(thread().<List<?>>at("$.messages")).hasSize(2);
    }
}
