package in.codefarm.ai.tools;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.BDDMockito.given;
import static org.mockito.BDDMockito.willAnswer;

import in.codefarm.ai.contract.OpenApiContract;
import in.codefarm.ai.jobs.service.JobWorker;
import in.codefarm.ai.llm.Cancellation;
import in.codefarm.ai.llm.EmbeddingGateway;
import in.codefarm.ai.llm.FinishReason;
import in.codefarm.ai.llm.LLMEvent;
import in.codefarm.ai.llm.LLMGateway;
import in.codefarm.ai.llm.LLMMessage;
import in.codefarm.ai.llm.LLMRequest;
import in.codefarm.ai.llm.ToolCall;
import in.codefarm.ai.support.Browser;
import in.codefarm.ai.support.FakeEmbeddings;
import in.codefarm.ai.support.PostgresTest;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import tools.jackson.databind.json.JsonMapper;

/** The tool loop with a scripted model: each call of the model plays the next round. */
@PostgresTest
@TestPropertySource(properties = "codefarm.tools.approval-timeout=3s")
class ToolsTest {

    private static final JsonMapper JSON = new JsonMapper();

    interface Round {
        void play(LLMRequest request, Consumer<LLMEvent> out, Cancellation cancellation) throws Exception;
    }

    record Event(String name, String data) {}

    @Autowired MockMvcTester mvc;
    @Autowired JdbcClient jdbc;
    @Autowired JobWorker jobs;
    @MockitoBean LLMGateway gateway;
    @MockitoBean EmbeddingGateway embeddings;

    private final List<LLMRequest> requests = new CopyOnWriteArrayList<>();
    private final ConcurrentLinkedQueue<Round> rounds = new ConcurrentLinkedQueue<>();
    private Browser browser;
    private String chat;

    @BeforeEach
    void setUp() {
        jdbc.sql("DELETE FROM jobs").update();
        browser = Browser.signedIn(mvc);
        chat = newChat("{}");
        given(embeddings.model()).willReturn("fake");
        willAnswer(call -> FakeEmbeddings.of(call.<List<String>>getArgument(0))).given(embeddings).embedPassages(any());
        willAnswer(call -> FakeEmbeddings.of(call.<String>getArgument(0))).given(embeddings).embedQuestion(any());
        willAnswer(call -> {
            LLMRequest request = call.getArgument(0);
            requests.add(request);
            Round round = rounds.poll();
            Consumer<LLMEvent> out = call.getArgument(2);
            if (round == null) {
                out.accept(new LLMEvent.ContentDelta("Done."));
            } else {
                round.play(request, out, call.getArgument(1));
            }
            if (!call.<Cancellation>getArgument(1).isCancelled()) {
                out.accept(new LLMEvent.Finished(FinishReason.STOP, 100, 5));
            }
            return null;
        }).given(gateway).stream(any(), any(), any());
    }

    private static Round asks(String name, String arguments) {
        return (request, out, cancellation) -> out.accept(
                new LLMEvent.ToolCallsRequested(List.of(new ToolCall(UUID.randomUUID().toString(), name, JSON.readTree(arguments)))));
    }

    private static Round says(String text) {
        return (request, out, cancellation) -> out.accept(new LLMEvent.ContentDelta(text));
    }

    private String newChat(String json) {
        return browser.post("/conversations", json).expect(201, "Conversation").at("$.id");
    }

    private String send(String text) {
        return browser.post("/conversations/" + chat + "/messages",
                        "{\"clientMessageId\":\"%s\",\"text\":\"%s\"}".formatted(UUID.randomUUID(), text))
                .expect(202, "SendMessageAccepted")
                .at("$.generationId");
    }

    /** Reads the stream to its end, and checks every event against the contract. */
    private List<Event> events(String generation) {
        List<Event> events = new ArrayList<>();
        for (String block : browser.get("/generations/" + generation + "/events").body().split("\n\n")) {
            String[] lines = block.split("\n");
            if (lines.length >= 3 && lines[0].startsWith("id: ")) {
                Event event = new Event(lines[1].substring(7), lines[2].substring(6));
                OpenApiContract.assertMatches("SseEventPayloads/properties/" + event.name(), event.data());
                events.add(event);
            }
        }
        return events;
    }

    private List<String> names(List<Event> events) {
        return events.stream().map(Event::name).filter(n -> n.startsWith("tool")).toList();
    }

    private Browser.Reply answer() {
        return browser.get("/conversations/" + chat + "/messages").expect(200, "MessageThread");
    }

    private Browser.Reply generation(String id) {
        return browser.get("/generations/" + id).expect(200, "Generation");
    }

    private String waitForApproval(String generation) throws InterruptedException {
        for (int i = 0; i < 200; i++) {
            if ("awaiting_approval".equals(generation(generation).at("$.status"))) {
                return answer().<List<String>>at("$.messages[1].content[?(@.type=='tool_call')].executionId").getFirst();
            }
            Thread.sleep(25);
        }
        throw new AssertionError("No approval was asked for");
    }

    private Map<String, Object> audit(String executionId) {
        return jdbc.sql("SELECT name, status, error_code, summary, edited_arguments::text AS edited FROM tool_executions WHERE id = :id")
                .param("id", UUID.fromString(executionId))
                .query()
                .singleRow();
    }

    private static List<LLMMessage> toolMessages(LLMRequest request) {
        return request.messages().stream().filter(m -> m.role() == LLMMessage.Role.TOOL).toList();
    }

    @Test
    void aToolResultFeedsTheFinalAnswer() {
        rounds.add(asks("calculator", "{\"expression\":\"1234 * 5678\"}"));
        rounds.add(says("It is 7,006,652."));
        String generation = send("What is 1234 times 5678?");
        List<Event> events = events(generation);

        assertThat(requests.getFirst().tools()).extracting(t -> t.name())
                .containsExactly("calculator", "current_time", "document_search", "model_info", "save_note");
        assertThat(requests.getFirst().messages().getFirst().text()).contains("You can call tools.");
        assertThat(names(events)).containsExactly("tool_call_requested", "tool_call_started", "tool_call_completed");
        LLMRequest second = requests.get(1);
        assertThat(second.messages().get(second.messages().size() - 2).toolCalls()).extracting(ToolCall::name).containsExactly("calculator");
        assertThat(toolMessages(second)).singleElement().satisfies(m -> {
            assertThat(m.text()).isEqualTo("1234 * 5678 = 7006652");
            assertThat(m.toolName()).isEqualTo("calculator");
        });

        Browser.Reply thread = answer();
        assertThat(thread.<List<String>>at("$.messages[1].content[*].type")).containsExactly("tool_call", "text");
        assertThat(thread.<String>at("$.messages[1].content[0].status")).isEqualTo("succeeded");
        assertThat(thread.<String>at("$.messages[1].content[0].summary")).isEqualTo("= 7006652");
        assertThat(thread.<String>at("$.messages[1].content[1].text")).isEqualTo("It is 7,006,652.");
        String executionId = thread.at("$.messages[1].content[0].executionId");
        assertThat(audit(executionId)).containsEntry("status", "SUCCEEDED").containsEntry("name", "calculator");
        assertThat(generation(generation).<String>at("$.promptVersion")).endsWith("+tools@v1");
        assertThat(generation(generation).<Integer>at("$.usage.completionTokens")).as("both rounds").isEqualTo(10);
    }

    @Test
    void forbiddenToolsAndBadArgumentsAreRefused_recorded_andExplainedToTheModel() {
        rounds.add(asks("delete_everything", "{}"));
        rounds.add(asks("calculator", "{\"expr\":\"1+1\"}"));
        rounds.add(asks("web_search", "{\"query\":\"news\"}"));
        rounds.add(asks("calculator", "{\"expression\":\"1 / 0\"}"));
        rounds.add(says("Sorry."));
        List<Event> events = events(send("Try things"));

        assertThat(events.stream().filter(e -> e.name().equals("tool_call_completed")).map(Event::data))
                .allSatisfy(d -> assertThat(d).contains("\"status\":\"failed\""))
                .hasSize(4);
        List<String> told = requests.subList(1, 5).stream().map(r -> toolMessages(r).getLast().text()).toList();
        assertThat(told.get(0)).contains("There is no tool called \"delete_everything\"");
        assertThat(told.get(1)).contains("The arguments don't fit").contains("expression");
        assertThat(told.get(2)).as("Milestone 9").contains("There is no tool called \"web_search\"");
        assertThat(told.get(3)).isEqualTo("The tool failed: Division by zero.");

        List<String> ids = answer().at("$.messages[1].content[?(@.type=='tool_call')].executionId");
        assertThat(ids.stream().map(this::audit).map(a -> a.get("error_code")))
                .containsExactly("UNKNOWN_TOOL", "INVALID_ARGUMENTS", "UNKNOWN_TOOL", null);
        assertThat(ids.stream().map(this::audit).map(a -> a.get("status"))).containsOnly("FAILED");
        assertThat(answer().<String>at("$.messages[1].status")).isEqualTo("complete");
    }

    @Test
    void approvalReleasesTheModel_andEditedArgumentsAreWhatRuns() throws Exception {
        CountDownLatch otherAnswered = new CountDownLatch(1);
        rounds.add(asks("save_note", "{\"title\":\"Kafka\",\"content\":\"Static membership.\"}"));
        String generation = send("Save a note about Kafka");
        String executionId = waitForApproval(generation);

        // Another chat's answer gets the model while this one waits for the user.
        rounds.add((request, out, cancellation) -> {
            out.accept(new LLMEvent.ContentDelta("Other answer"));
            otherAnswered.countDown();
        });
        String other = newChat("{}");
        browser.post("/conversations/" + other + "/messages", "{\"clientMessageId\":\"%s\",\"text\":\"Hi\"}".formatted(UUID.randomUUID()))
                .expect(202, "SendMessageAccepted");
        assertThat(otherAnswered.await(5, TimeUnit.SECONDS)).as("the waiting answer gave up the model").isTrue();

        Browser stranger = Browser.signedIn(mvc);
        stranger.post("/tool-executions/" + executionId + "/approve", null).expectProblem(404, "NOT_FOUND");
        browser.post("/tool-executions/" + executionId + "/approve", "{\"arguments\":{\"title\":\"x\"}}").expectProblem(400, "VALIDATION_FAILED");
        browser.post("/tool-executions/" + executionId + "/approve", "{\"arguments\":{\"title\":\" \",\"content\":\"y\"}}")
                .expectProblem(400, "VALIDATION_FAILED");
        rounds.add(says("Saved."));
        assertThat(browser.post("/tool-executions/" + executionId + "/approve",
                "{\"arguments\":{\"title\":\"Kafka checklist\",\"content\":\"Static membership.\"}}").status()).isEqualTo(204);
        List<Event> events = events(generation);

        assertThat(names(events)).containsExactly("tool_call_requested", "tool_approval_required", "tool_call_started", "tool_call_completed");
        assertThat(events.stream().filter(e -> e.name().equals("tool_call_started")).findFirst().orElseThrow().data()).contains("Kafka checklist");
        assertThat(browser.get("/documents").<List<String>>at("$[*].fileName")).contains("notes/Kafka checklist.md");
        assertThat(audit(executionId)).containsEntry("status", "SUCCEEDED");
        assertThat((String) audit(executionId).get("edited")).contains("Kafka checklist");
        browser.post("/tool-executions/" + executionId + "/approve", null).expectProblem(409, "CONFLICT");
        assertThat(generation(generation).<String>at("$.status")).isEqualTo("completed");
    }

    @Test
    void aRejectionIsHandledByTheModel() throws Exception {
        rounds.add(asks("save_note", "{\"title\":\"Kafka\",\"content\":\"Notes.\"}"));
        String generation = send("Save a note");
        String executionId = waitForApproval(generation);
        rounds.add(says("All right, I won't save it."));
        assertThat(browser.post("/tool-executions/" + executionId + "/reject", null).status()).isEqualTo(204);
        events(generation);

        assertThat(toolMessages(requests.getLast()).getLast().text()).contains("The user declined");
        Browser.Reply thread = answer();
        assertThat(thread.<String>at("$.messages[1].content[0].status")).isEqualTo("rejected");
        assertThat(thread.<String>at("$.messages[1].content[1].text")).isEqualTo("All right, I won't save it.");
        assertThat(audit(executionId)).containsEntry("status", "REJECTED");
        browser.post("/tool-executions/" + executionId + "/reject", null).expectProblem(409, "CONFLICT");
    }

    @Test
    void anUnansweredApprovalExpires() throws Exception {
        rounds.add(asks("save_note", "{\"title\":\"Kafka\",\"content\":\"Notes.\"}"));
        String generation = send("Save a note");
        String executionId = waitForApproval(generation);
        Instant asked = Instant.now();
        events(generation);

        assertThat(Duration.between(asked, Instant.now())).isLessThan(Duration.ofSeconds(6));
        assertThat(toolMessages(requests.getLast()).getLast().text()).contains("did not answer in time");
        assertThat(answer().<String>at("$.messages[1].content[0].status")).isEqualTo("expired");
        assertThat(audit(executionId)).containsEntry("status", "EXPIRED");
        browser.post("/tool-executions/" + executionId + "/approve", null).expectProblem(409, "CONFLICT");
    }

    @Test
    void stoppingWhileWaitingForApprovalEndsTheAnswer() throws Exception {
        rounds.add(asks("save_note", "{\"title\":\"Kafka\",\"content\":\"Notes.\"}"));
        String generation = send("Save a note");
        String executionId = waitForApproval(generation);
        browser.post("/generations/" + generation + "/cancel", null).expect(202, "Generation");
        events(generation);

        assertThat(generation(generation).<String>at("$.status")).isEqualTo("cancelled");
        assertThat(audit(executionId)).containsEntry("status", "CANCELLED");
        assertThat(requests).hasSize(1);
    }

    @Test
    void stoppingWhileAToolRunsStopsIt() throws Exception {
        browser.upload("/documents", "notes.md", "# Notes\n\nSome text about Kafka.".getBytes()).expect(201, "Document");
        while (jobs.runNext()) {}
        // The search before the answer is quick. The tool's own search hangs, as a slow model would.
        CountDownLatch searching = new CountDownLatch(1);
        java.util.concurrent.atomic.AtomicInteger searches = new java.util.concurrent.atomic.AtomicInteger();
        willAnswer(call -> {
            if (searches.incrementAndGet() > 1) {
                searching.countDown();
                Thread.sleep(30_000);
            }
            return FakeEmbeddings.of(call.<String>getArgument(0));
        }).given(embeddings).embedQuestion(any());
        rounds.add(asks("document_search", "{\"query\":\"kafka\"}"));
        String generation = send("Search my notes");
        assertThat(searching.await(10, TimeUnit.SECONDS)).isTrue();
        Instant stopped = Instant.now();
        browser.post("/generations/" + generation + "/cancel", null).expect(202, "Generation");
        events(generation);

        assertThat(Duration.between(stopped, Instant.now())).isLessThan(Duration.ofSeconds(5));
        assertThat(generation(generation).<String>at("$.status")).isEqualTo("cancelled");
        String executionId = answer().<List<String>>at("$.messages[1].content[?(@.type=='tool_call')].executionId").getFirst();
        assertThat(audit(executionId)).containsEntry("status", "CANCELLED");
        assertThat(requests).as("the model isn't asked again").hasSize(1);
    }

    @Test
    void theLoopStopsAtItsLimit() {
        for (int i = 0; i < 10; i++) {
            rounds.add(asks("current_time", "{}"));
        }
        String generation = send("Loop");
        events(generation);

        assertThat(requests).hasSize(5);
        assertThat(requests.subList(0, 4)).allSatisfy(r -> assertThat(r.tools()).isNotEmpty());
        assertThat(requests.getLast().tools()).as("the last round has to answer").isEmpty();
        assertThat(generation(generation).<String>at("$.finishReason")).isEqualTo("tool_limit");
        assertThat(answer().<List<String>>at("$.messages[1].content[?(@.type=='tool_call')].status")).hasSize(4).containsOnly("succeeded");
    }

    @Test
    void atMostThreeCallsRunAtOnce() {
        rounds.add((request, out, cancellation) -> out.accept(new LLMEvent.ToolCallsRequested(List.of(
                new ToolCall("1", "current_time", JSON.readTree("{}")),
                new ToolCall("2", "current_time", JSON.readTree("{}")),
                new ToolCall("3", "current_time", JSON.readTree("{}")),
                new ToolCall("4", "current_time", JSON.readTree("{}"))))));
        events(send("Many"));
        assertThat(toolMessages(requests.get(1))).hasSize(4).last().satisfies(m -> assertThat(m.text()).startsWith("Not run: at most 3"));
        assertThat(answer().<List<String>>at("$.messages[1].content[?(@.type=='tool_call')]")).hasSize(3);
    }

    @Test
    void aModelWithoutToolsGetsNone() {
        chat = newChat("{\"modelId\":\"deepseek-r1\"}");
        String generation = send("Hi");
        events(generation);
        assertThat(requests.getFirst().tools()).isEmpty();
        assertThat(requests.getFirst().messages().getFirst().text()).doesNotContain("You can call tools.");
        assertThat(generation(generation).<String>at("$.promptVersion")).isEqualTo("system/general@v1");
    }

    @Test
    void foundPassagesCanBeCited() {
        browser.upload("/documents", "kafka.md", "# Kafka\n\nSet group.instance.id for static membership.".getBytes()).expect(201, "Document");
        while (jobs.runNext()) {}
        rounds.add(asks("document_search", "{\"query\":\"static membership\"}"));
        rounds.add(says("Use group.instance.id [2]. Not [7]."));
        events(send("Hello"));

        String result = toolMessages(requests.getLast()).getLast().text();
        assertThat(result).as("numbered after the passage already in the prompt").contains("<document number=\"2\" file=\"kafka.md\"");
        Browser.Reply thread = answer();
        assertThat(thread.<String>at("$.messages[1].content[0].summary")).isEqualTo("1 passage");
        assertThat(thread.<List<String>>at("$.messages[1].content[0].results[*].title")).containsExactly("kafka.md");
        assertThat(thread.<String>at("$.messages[1].content[1].text")).isEqualTo("Use group.instance.id [2]. Not.");
        assertThat(thread.<List<Integer>>at("$.messages[1].content[?(@.type=='citation')].marker")).containsExactly(2);
    }
}
