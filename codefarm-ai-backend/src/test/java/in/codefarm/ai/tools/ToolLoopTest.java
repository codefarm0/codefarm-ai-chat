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
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import tools.jackson.databind.json.JsonMapper;

/** A scripted model: each call of the model plays the next round. */
abstract class ToolLoopTest {

    protected static final JsonMapper JSON = new JsonMapper();

    interface Round {
        void play(LLMRequest request, Consumer<LLMEvent> out, Cancellation cancellation) throws Exception;
    }

    record Event(String name, String data) {}

    @Autowired protected MockMvcTester mvc;
    @Autowired protected JdbcClient jdbc;
    @Autowired protected JobWorker jobs;
    @MockitoBean protected LLMGateway gateway;
    @MockitoBean protected EmbeddingGateway embeddings;

    protected final List<LLMRequest> requests = new CopyOnWriteArrayList<>();
    protected final ConcurrentLinkedQueue<Round> rounds = new ConcurrentLinkedQueue<>();
    protected Browser browser;
    protected String chat;

    @BeforeEach
    void scriptTheModel() {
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

    protected static Round asks(String name, String arguments) {
        return (request, out, cancellation) -> out.accept(
                new LLMEvent.ToolCallsRequested(List.of(new ToolCall(UUID.randomUUID().toString(), name, JSON.readTree(arguments)))));
    }

    protected static Round says(String text) {
        return (request, out, cancellation) -> out.accept(new LLMEvent.ContentDelta(text));
    }

    protected String newChat(String json) {
        return browser.post("/conversations", json).expect(201, "Conversation").at("$.id");
    }

    protected String send(String text) {
        return browser.post("/conversations/" + chat + "/messages",
                        "{\"clientMessageId\":\"%s\",\"text\":\"%s\"}".formatted(UUID.randomUUID(), text))
                .expect(202, "SendMessageAccepted")
                .at("$.generationId");
    }

    /** Reads the stream to its end, and checks every event against the contract. */
    protected List<Event> events(String generation) {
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

    protected List<String> names(List<Event> events) {
        return events.stream().map(Event::name).filter(n -> n.startsWith("tool")).toList();
    }

    protected Browser.Reply answer() {
        return browser.get("/conversations/" + chat + "/messages").expect(200, "MessageThread");
    }

    protected Browser.Reply generation(String id) {
        return browser.get("/generations/" + id).expect(200, "Generation");
    }

    protected String waitForApproval(String generation) throws InterruptedException {
        for (int i = 0; i < 200; i++) {
            if ("awaiting_approval".equals(generation(generation).at("$.status"))) {
                return answer().<List<String>>at("$.messages[1].content[?(@.status=='awaiting_approval')].executionId").getFirst();
            }
            Thread.sleep(25);
        }
        throw new AssertionError("No approval was asked for");
    }

    protected Map<String, Object> audit(String executionId) {
        return jdbc.sql("SELECT name, status, error_code, summary, edited_arguments::text AS edited FROM tool_executions WHERE id = :id")
                .param("id", UUID.fromString(executionId))
                .query()
                .singleRow();
    }

    protected static List<LLMMessage> toolMessages(LLMRequest request) {
        return request.messages().stream().filter(m -> m.role() == LLMMessage.Role.TOOL).toList();
    }
}
