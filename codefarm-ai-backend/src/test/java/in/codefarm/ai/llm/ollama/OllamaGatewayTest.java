package in.codefarm.ai.llm.ollama;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import in.codefarm.ai.common.ApiException;
import in.codefarm.ai.common.ErrorCode;
import in.codefarm.ai.llm.Cancellation;
import in.codefarm.ai.llm.FinishReason;
import in.codefarm.ai.llm.LLMEvent;
import in.codefarm.ai.llm.LLMEvent.ContentDelta;
import in.codefarm.ai.llm.LLMEvent.Finished;
import in.codefarm.ai.llm.LLMEvent.ThinkingDelta;
import in.codefarm.ai.llm.LLMMessage;
import in.codefarm.ai.llm.LLMRequest;
import in.codefarm.ai.llm.Model;
import in.codefarm.ai.llm.ModelCapability;
import in.codefarm.ai.llm.ToolCall;
import in.codefarm.ai.llm.ToolSpec;
import in.codefarm.ai.support.StubOllama;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;

class OllamaGatewayTest {

    private final StubOllama ollama = new StubOllama((request, reply) -> {
        reply.say("Hello ");
        reply.say("there");
        reply.done("stop", 12, 3);
    });
    private final OllamaGateway gateway =
            new OllamaGateway(new OllamaProperties(ollama.url(), Duration.ofSeconds(1), Duration.ofMillis(700)));
    private final List<LLMEvent> events = new ArrayList<>();

    @AfterEach
    void stop() {
        ollama.close();
    }

    private static LLMRequest request(ModelCapability... capabilities) {
        Model model = new Model("qwen2.5-7b", "Qwen 2.5 7B", "qwen2.5:7b", Set.of(capabilities), 16384, 2048, "10m", true);
        return new LLMRequest(model, List.of(
                new LLMMessage(LLMMessage.Role.USER, "One"),
                new LLMMessage(LLMMessage.Role.ASSISTANT, "Answer"),
                new LLMMessage(LLMMessage.Role.USER, "Two")));
    }

    private void ask(ModelCapability... capabilities) {
        gateway.stream(request(capabilities), new Cancellation(), events::add);
    }

    private String text() {
        StringBuilder text = new StringBuilder();
        events.forEach(e -> {
            if (e instanceof ContentDelta(String t)) {
                text.append(t);
            }
        });
        return text.toString();
    }

    @Test
    void streamsTheAnswer_andSendsTheCatalogsOptions() {
        ask();
        assertThat(text()).isEqualTo("Hello there");
        assertThat(events.getLast()).isEqualTo(new Finished(FinishReason.STOP, 12, 3));

        JsonNode sent = ollama.requests.getFirst();
        assertThat(sent.get("model").asString()).isEqualTo("qwen2.5:7b");
        assertThat(sent.get("keep_alive").asString()).isEqualTo("10m");
        assertThat(sent.at("/options/num_ctx").asInt()).isEqualTo(16384);
        assertThat(sent.at("/options/num_predict").asInt()).isEqualTo(2048);
        assertThat(sent.path("think").asBoolean(false)).isFalse();
        assertThat(sent.get("messages").findValuesAsString("content")).containsExactly("One", "Answer", "Two");
        assertThat(sent.get("messages").findValuesAsString("role")).containsExactly("user", "assistant", "user");
    }

    @Test
    void toolsAreOffered_callsComeBack_andResultsGoToTheModel() {
        ollama.script((request, reply) -> {
            reply.callTool("calculator", java.util.Map.of("expression", "2+2"));
            reply.done("stop", 40, 8);
        });
        ToolSpec calculator = new ToolSpec("calculator", "Calculates.",
                "{\"type\":\"object\",\"required\":[\"expression\"],\"properties\":{\"expression\":{\"type\":\"string\"}}}");
        gateway.stream(request(ModelCapability.TOOLS).withTools(List.of(calculator)), new Cancellation(), events::add);

        JsonNode offered = ollama.requests.getFirst().get("tools");
        assertThat(offered).hasSize(1);
        assertThat(offered.at("/0/function/name").asString()).isEqualTo("calculator");
        assertThat(offered.at("/0/function/parameters/required/0").asString()).isEqualTo("expression");
        ToolCall call = events.stream().filter(LLMEvent.ToolCallsRequested.class::isInstance)
                .map(e -> ((LLMEvent.ToolCallsRequested) e).calls().getFirst()).findFirst().orElseThrow();
        assertThat(call.name()).isEqualTo("calculator");
        assertThat(call.arguments().get("expression").asString()).isEqualTo("2+2");
        assertThat(call.id()).as("made up, since Ollama gives none").isNotBlank();
        assertThat(events.getLast()).isInstanceOf(Finished.class);

        // The next round: the call and its result, in Ollama's form.
        List<LLMMessage> next = new ArrayList<>(request().messages());
        next.add(LLMMessage.askedFor("", List.of(call)));
        next.add(LLMMessage.toolResult(call, "2+2 = 4"));
        gateway.stream(new LLMRequest(request().model(), next), new Cancellation(), events::add);
        JsonNode messages = ollama.requests.get(1).get("messages");
        assertThat(messages.findValuesAsString("role")).containsExactly("user", "assistant", "user", "assistant", "tool");
        assertThat(messages.at("/3/tool_calls/0/function/name").asString()).isEqualTo("calculator");
        assertThat(messages.at("/3/tool_calls/0/function/arguments/expression").asString()).isEqualTo("2+2");
        assertThat(messages.at("/4/content").asString()).isEqualTo("2+2 = 4");
        assertThat(ollama.requests.get(1).path("tools")).as("none offered this time").isEmpty();
    }

    @Test
    void instructionsAreASystemMessage() {
        gateway.stream(new LLMRequest(request().model(), List.of(
                new LLMMessage(LLMMessage.Role.SYSTEM, "Be brief"), new LLMMessage(LLMMessage.Role.USER, "Hi"))), new Cancellation(), events::add);
        assertThat(ollama.requests.getFirst().get("messages").findValuesAsString("role")).containsExactly("system", "user");
    }

    @Test
    void thinkingIsKeptApart() {
        ollama.script((request, reply) -> {
            reply.think("Hmm");
            reply.say("42");
            reply.done("length", 5, 9);
        });
        ask(ModelCapability.THINKING);
        assertThat(events).containsExactly(
                new ThinkingDelta("Hmm"), new ContentDelta("42"), new Finished(FinishReason.LENGTH, 5, 9));
        assertThat(ollama.requests.getFirst().get("think").asBoolean()).isTrue();
    }

    @Test
    void aRequestCanBeShort_andWithoutThinking() {
        LLMRequest full = request(ModelCapability.THINKING);
        gateway.stream(new LLMRequest(full.model(), full.messages(), 40, false), new Cancellation(), events::add);
        JsonNode sent = ollama.requests.getFirst();
        assertThat(sent.get("think").isBoolean()).isTrue();
        assertThat(sent.get("think").asBoolean()).isFalse();
        assertThat(sent.at("/options/num_predict").asInt()).isEqualTo(40);
        assertThat(sent.at("/options/num_ctx").asInt()).isEqualTo(16384);
    }

    @Test
    void cancellingClosesTheConnection_andKeepsWhatHasArrived() throws Exception {
        ollama.script((request, reply) -> reply.sayWords("word ".repeat(2000), Duration.ofMillis(5)));
        Cancellation cancellation = new Cancellation();
        gateway.stream(request(), cancellation, event -> {
            events.add(event);
            if (text().length() > 50) {
                cancellation.cancel();
            }
        });
        assertThat(text()).startsWith("word word ").hasSizeLessThan(5000);
        assertThat(events).noneMatch(Finished.class::isInstance);
        assertThat(ollama.abandoned.poll(5, TimeUnit.SECONDS)).as("Ollama still has a client").isNotNull();
    }

    @Test
    void cancelledBeforeTheFirstWordItReturnsAtOnce() {
        ollama.script((request, reply) -> Thread.sleep(500));
        Cancellation cancellation = new Cancellation();
        Thread.startVirtualThread(() -> {
            try {
                Thread.sleep(100);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
            cancellation.cancel();
        });
        long start = System.nanoTime();
        gateway.stream(request(), cancellation, events::add);
        assertThat(Duration.ofNanos(System.nanoTime() - start)).isLessThan(Duration.ofMillis(450));
        assertThat(events).isEmpty();
    }

    private void assertFails(ErrorCode code, String message) {
        assertThatThrownBy(this::ask).isInstanceOfSatisfying(ApiException.class, e -> {
            assertThat(e.code()).isEqualTo(code);
            assertThat(e.getMessage()).contains(message);
        });
    }

    @Test
    void aMissingModelSaysHowToInstallIt() {
        ollama.script((request, reply) -> reply.error(404, "model 'qwen2.5:7b' not found"));
        assertFails(ErrorCode.MODEL_NOT_FOUND, "ollama pull qwen2.5:7b");
    }

    @Test
    void silenceIsAFailure() {
        ollama.script((request, reply) -> {
            reply.say("Hello");
            Thread.sleep(3000);
        });
        assertFails(ErrorCode.INTERNAL, "stopped responding");
        assertThat(text()).isEqualTo("Hello");
    }

    @Test
    void noOllamaIsAClearFailure() {
        ollama.close();
        assertFails(ErrorCode.MODEL_UNAVAILABLE, "Start Ollama");
    }

    @Test
    void anErrorInsideOllamaIsAFailure() {
        ollama.script((request, reply) -> reply.error(500, "llama runner process has terminated"));
        assertFails(ErrorCode.INTERNAL, "Ollama couldn't run Qwen 2.5 7B");
    }

    @Test
    void aBugInTheConsumerIsNotBlamedOnOllama() {
        assertThatThrownBy(() -> gateway.stream(request(), new Cancellation(), e -> {
            throw new IllegalStateException("database");
        })).isInstanceOf(IllegalStateException.class).hasMessage("database");
    }
}
