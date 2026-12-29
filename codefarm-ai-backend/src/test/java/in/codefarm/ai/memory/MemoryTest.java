package in.codefarm.ai.memory;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.BDDMockito.given;
import static org.mockito.BDDMockito.willAnswer;
import static org.mockito.BDDMockito.willThrow;

import in.codefarm.ai.common.ApiException;
import in.codefarm.ai.common.ErrorCode;
import in.codefarm.ai.contract.OpenApiContract;
import in.codefarm.ai.jobs.service.JobWorker;
import in.codefarm.ai.llm.Cancellation;
import in.codefarm.ai.llm.EmbeddingGateway;
import in.codefarm.ai.llm.FinishReason;
import in.codefarm.ai.llm.LLMEvent;
import in.codefarm.ai.llm.LLMGateway;
import in.codefarm.ai.llm.LLMRequest;
import in.codefarm.ai.support.Browser;
import in.codefarm.ai.support.FakeEmbeddings;
import in.codefarm.ai.support.PostgresTest;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Queue;
import java.util.UUID;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.function.Consumer;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import tools.jackson.databind.json.JsonMapper;

/**
 * The acceptance of Milestone 10. The fake vectors count shared words, which gives other numbers than
 * nomic-embed-text, so the threshold is lower here.
 */
@PostgresTest
@TestPropertySource(properties = {"codefarm.memory.min-similarity=0.3", "codefarm.memory.suggestions=true"})
class MemoryTest {

    private static final JsonMapper JSON = new JsonMapper();

    @Autowired MockMvcTester mvc;
    @Autowired JdbcClient jdbc;
    @Autowired JobWorker jobs;
    @MockitoBean LLMGateway gateway;
    @MockitoBean EmbeddingGateway embeddings;

    private final List<LLMRequest> requests = new CopyOnWriteArrayList<>();
    /** What the model writes, one reply per answer. "Done." when empty. */
    private final Queue<String> replies = new ConcurrentLinkedQueue<>();
    /** What it writes when asked for suggestions. */
    private volatile String suggestions = "NONE";
    private Browser browser;

    @BeforeEach
    void setUp() {
        jdbc.sql("DELETE FROM jobs").update();
        browser = Browser.signedIn(mvc);
        given(embeddings.model()).willReturn("fake");
        willAnswer(call -> FakeEmbeddings.of(call.<List<String>>getArgument(0))).given(embeddings).embedPassages(any());
        willAnswer(call -> FakeEmbeddings.of(call.<String>getArgument(0))).given(embeddings).embedQuestion(any());
        willAnswer(call -> {
            requests.add(call.getArgument(0));
            Consumer<LLMEvent> out = call.getArgument(2);
            LLMRequest request = call.getArgument(0);
            boolean suggesting = request.messages().getLast().text().contains("<message>");
            boolean titling = request.messages().getLast().text().startsWith("Write a title");
            String reply = suggesting ? suggestions : titling ? "A title" : replies.poll();
            out.accept(new LLMEvent.ContentDelta(reply == null ? "Done." : reply));
            if (!call.<Cancellation>getArgument(1).isCancelled()) {
                out.accept(new LLMEvent.Finished(FinishReason.STOP, 100, 5));
            }
            return null;
        }).given(gateway).stream(any(), any(), any());
    }

    // ---------- Helpers ----------

    private String newChat(boolean temporary) {
        return browser.post("/conversations", "{\"isTemporary\":%s}".formatted(temporary)).expect(201, "Conversation").at("$.id");
    }

    private String ask(String chat, String text) {
        String generation = browser.post("/conversations/" + chat + "/messages",
                        "{\"clientMessageId\":\"%s\",\"text\":\"%s\"}".formatted(UUID.randomUUID(), text))
                .expect(202, "SendMessageAccepted")
                .at("$.generationId");
        List<String> events = new ArrayList<>();
        for (String block : browser.get("/generations/" + generation + "/events").body().split("\n\n")) {
            String[] lines = block.split("\n");
            if (lines.length >= 3 && lines[0].startsWith("id: ")) {
                OpenApiContract.assertMatches("SseEventPayloads/properties/" + lines[1].substring(7), lines[2].substring(6));
                events.add(lines[1].substring(7));
            }
        }
        assertThat(events).last().isEqualTo("generation_completed");
        return generation;
    }

    private String answerText(String chat) {
        return browser.get("/conversations/" + chat + "/messages").expect(200, "MessageThread")
                .<List<String>>at("$.messages[-1].content[?(@.type=='text')].text").getFirst();
    }

    private Browser.Reply memories() {
        return listOf(browser);
    }

    /** Checks each memory against the contract. */
    private static Browser.Reply listOf(Browser user) {
        Browser.Reply reply = user.get("/memories");
        assertThat(reply.status()).isEqualTo(200);
        for (Object memory : reply.<List<Object>>at("$")) {
            OpenApiContract.assertMatches("Memory", JSON.writeValueAsString(memory));
        }
        return reply;
    }

    private String add(String content) {
        return browser.post("/memories", "{\"content\":\"%s\"}".formatted(content)).expect(201, "Memory").at("$.id");
    }

    /** What the model was shown last, as one text. */
    private String lastPrompt() {
        return requests.getLast().messages().getFirst().text();
    }

    private Map<String, Object> memoryLayer(String generation) {
        return browser.get("/generations/" + generation).expect(200, "Generation")
                .<List<Map<String, Object>>>at("$.contextManifest.layers[?(@.kind=='memories')]").getFirst();
    }

    private void setMemory(boolean enabled) {
        browser.patch("/settings", "{\"memoryEnabled\":%s}".formatted(enabled)).expect(200, "UserSettings");
    }

    private int queued() {
        return jdbc.sql("SELECT count(*) FROM jobs WHERE type = 'extract_memory_candidates'").query(Integer.class).single();
    }

    // ---------- Managing memories ----------

    @Test
    void memoriesCanBeAddedCorrectedPausedAndDeleted() {
        String first = add("Deploys on Fridays.");
        String second = add("  Prefers Kotlin over Java.  ");
        Browser.Reply list = memories();
        assertThat(list.<List<String>>at("$[*].content")).containsExactly("Prefers Kotlin over Java.", "Deploys on Fridays.");
        assertThat(list.<List<String>>at("$[*].origin")).containsOnly("explicit");
        assertThat(list.<List<String>>at("$[*].status")).containsOnly("active");
        assertThat(list.<List<Object>>at("$[*].source")).containsOnly((Object) null);

        browser.post("/memories", "{\"content\":\"deploys ON fridays.\"}").expectProblem(409, "CONFLICT");
        browser.patch("/memories/" + second, "{\"content\":\"Deploys on Fridays.\"}").expectProblem(409, "CONFLICT");

        Browser.Reply corrected = browser.patch("/memories/" + first, "{\"content\":\"Deploys on Thursdays.\"}").expect(200, "Memory");
        assertThat(corrected.<String>at("$.content")).isEqualTo("Deploys on Thursdays.");
        assertThat(browser.patch("/memories/" + first, "{\"status\":\"disabled\"}").expect(200, "Memory").<String>at("$.status"))
                .isEqualTo("disabled");
        assertThat(browser.patch("/memories/" + first, "{\"status\":\"active\"}").expect(200, "Memory").<String>at("$.status"))
                .isEqualTo("active");

        assertThat(browser.delete("/memories/" + first).status()).isEqualTo(204);
        browser.delete("/memories/" + first).expectProblem(404, "NOT_FOUND");
        assertThat(memories().<List<String>>at("$[*].id")).containsExactly(second);
        assertThat(browser.delete("/memories").status()).isEqualTo(204);
        assertThat(memories().<List<?>>at("$")).isEmpty();
    }

    @Test
    void wrongValuesChangeNothing() {
        String id = add("Deploys on Fridays.");
        browser.post("/memories", "{\"content\":\"   \"}").expectProblem(400, "VALIDATION_FAILED");
        browser.post("/memories", "{\"content\":\"%s\"}".formatted("x".repeat(501))).expectProblem(400, "VALIDATION_FAILED");
        browser.post("/memories", "{\"content\":\"My password is hunter2\"}").expectProblem(400, "VALIDATION_FAILED");
        browser.patch("/memories/" + id, "{}").expectProblem(400, "VALIDATION_FAILED");
        browser.patch("/memories/" + id, "{\"status\":\"candidate\"}").expectProblem(400, "VALIDATION_FAILED");
        browser.patch("/memories/" + id, "{\"status\":\"forgotten\"}").expectProblem(400, "VALIDATION_FAILED");
        browser.patch("/memories/" + UUID.randomUUID(), "{\"status\":\"active\"}").expectProblem(404, "NOT_FOUND");
        assertThat(memories().<List<String>>at("$[*].content")).containsExactly("Deploys on Fridays.");
    }

    // ---------- Saving in a chat ----------

    @Test
    void rememberThatSavesAtOnce_withoutTheModel() {
        String chat = newChat(false);
        String generation = ask(chat, "Remember that I deploy on Fridays");
        assertThat(requests).isEmpty();
        assertThat(answerText(chat)).isEqualTo(Memories.reply(Memories.Saved.SAVED));
        Browser.Reply thread = browser.get("/conversations/" + chat + "/messages").expect(200, "MessageThread");
        assertThat(thread.<List<String>>at("$.messages[-1].content[?(@.type=='tool_call')].name")).containsExactly("save_memory");
        assertThat(thread.<List<String>>at("$.messages[-1].content[?(@.type=='tool_call')].status")).containsExactly("succeeded");

        Browser.Reply list = memories();
        assertThat(list.<List<String>>at("$[*].content")).containsExactly("I deploy on Fridays.");
        assertThat(list.<String>at("$[0].origin")).isEqualTo("explicit");
        assertThat(list.<String>at("$[0].source.conversationId")).isEqualTo(chat);
        assertThat(list.<String>at("$[0].source.title")).isEqualTo("Remember that I deploy on Fridays");
        assertThat(browser.get("/generations/" + generation).expect(200, "Generation").<String>at("$.truncation")).isEqualTo("none");
        assertThat(queued()).isZero();
    }

    @Test
    void askingAgainBringsBackAPausedMemory() {
        String id = add("I deploy on Fridays.");
        browser.patch("/memories/" + id, "{\"status\":\"disabled\"}").expect(200, "Memory");
        ask(newChat(false), "Remember that I deploy on Fridays.");
        assertThat(memories().<List<String>>at("$[*].status")).containsExactly("active");
    }

    @Test
    void temporaryChats_theSwitchAndSecretsSaveNothing() {
        ask(newChat(true), "Remember that I deploy on Fridays");
        assertThat(answerText(lastChat())).isEqualTo(Memories.reply(Memories.Saved.TEMPORARY));

        String chat = newChat(false);
        ask(chat, "Remember that my password is hunter2");
        assertThat(answerText(chat)).isEqualTo(Memories.reply(Memories.Saved.SECRET));

        setMemory(false);
        ask(chat, "Remember that I deploy on Fridays");
        assertThat(answerText(chat)).isEqualTo(Memories.reply(Memories.Saved.OFF));
        assertThat(memories().<List<?>>at("$")).isEmpty();
        assertThat(requests).isEmpty();
    }

    private String lastChat() {
        return jdbc.sql("SELECT id::text FROM conversations ORDER BY created_at DESC LIMIT 1").query(String.class).single();
    }

    // ---------- Using memories ----------

    @Test
    void aMemoryIsUsedInAnotherChatWhenRelevant_andLeftOutWhenNot() {
        ask(newChat(false), "Remember that I deploy kubernetes releases on Fridays");
        add("Has a dog named Biscuit.");

        String relevant = ask(newChat(false), "When should I deploy the kubernetes releases?");
        assertThat(lastPrompt()).contains("<memories>\n- I deploy kubernetes releases on Fridays.\n</memories>").doesNotContain("Biscuit");
        assertThat(memoryLayer(relevant)).containsEntry("included", 1).containsEntry("available", 2);

        String unrelated = ask(newChat(false), "Summarise the French revolution");
        assertThat(lastPrompt()).doesNotContain("<memories>");
        assertThat(memoryLayer(unrelated)).containsEntry("included", 0).containsEntry("available", 2);
    }

    @Test
    void pausedMemoriesAndTheSwitchKeepThemOut() {
        String id = add("Deploys kubernetes releases on Fridays.");
        String chat = newChat(false);
        browser.patch("/memories/" + id, "{\"status\":\"disabled\"}").expect(200, "Memory");
        ask(chat, "When should I deploy kubernetes releases?");
        assertThat(lastPrompt()).doesNotContain("<memories>");

        browser.patch("/memories/" + id, "{\"status\":\"active\"}").expect(200, "Memory");
        setMemory(false);
        ask(chat, "When should I deploy kubernetes releases?");
        assertThat(lastPrompt()).doesNotContain("<memories>");

        setMemory(true);
        ask(chat, "When should I deploy kubernetes releases?");
        assertThat(lastPrompt()).contains("Deploys kubernetes releases on Fridays.");
    }

    @Test
    void withoutTheEmbeddingModel_memoriesAreFoundByTheirWords() {
        add("Deploys kubernetes releases on Fridays.");
        willThrow(new ApiException(ErrorCode.MODEL_NOT_FOUND, "missing")).given(embeddings).embedPassages(any());
        willThrow(new ApiException(ErrorCode.MODEL_NOT_FOUND, "missing")).given(embeddings).embedQuestion(any());
        String chat = newChat(false);
        ask(chat, "How do I roll back kubernetes?");
        assertThat(lastPrompt()).contains("Deploys kubernetes releases on Fridays.");
        ask(chat, "Tell me a joke");
        assertThat(lastPrompt()).doesNotContain("<memories>");
    }

    @Test
    void aChangedMemoryIsEmbeddedAgain() {
        String id = add("Deploys kubernetes releases on Fridays.");
        String chat = newChat(false);
        ask(chat, "When should I deploy kubernetes releases?");
        browser.patch("/memories/" + id, "{\"content\":\"Has a dog named Biscuit.\"}").expect(200, "Memory");
        ask(chat, "When should I deploy kubernetes releases?");
        assertThat(lastPrompt()).doesNotContain("<memories>");
        ask(chat, "What should I feed my dog Biscuit?");
        assertThat(lastPrompt()).contains("Has a dog named Biscuit.");
    }

    // ---------- Suggestions ----------

    @Test
    void suggestionsComeFromTheUsersMessage_andAreUsedOnlyOnceAccepted() {
        String chat = newChat(false);
        replies.add("Store amounts as BigDecimal.");
        ask(chat, "I work at a bank as a backend engineer. How should I store money amounts?");
        assertThat(queued()).isOne();

        suggestions = "- Works at a bank as a backend engineer.\n- Prefers programming.";
        while (jobs.runNext()) {}
        String asked = requests.getLast().messages().getLast().text();
        assertThat(asked).contains("I work at a bank").doesNotContain("BigDecimal");

        Browser.Reply list = memories();
        assertThat(list.<List<String>>at("$[*].content")).containsExactly("Works at a bank as a backend engineer.");
        assertThat(list.<String>at("$[0].origin")).isEqualTo("extracted");
        assertThat(list.<String>at("$[0].status")).isEqualTo("candidate");
        assertThat(list.<String>at("$[0].source.conversationId")).isEqualTo(chat);

        ask(newChat(false), "Which backend engineer interview questions come up at a bank?");
        assertThat(lastPrompt()).doesNotContain("<memories>");

        browser.patch("/memories/" + list.<String>at("$[0].id"), "{\"status\":\"active\"}").expect(200, "Memory");
        ask(newChat(false), "Which backend engineer interview questions come up at a bank?");
        assertThat(lastPrompt()).contains("Works at a bank as a backend engineer.");
    }

    @Test
    void nothingIsSuggestedFromTemporaryChats_otherQuestions_orWithTheSwitchOff() {
        ask(newChat(true), "I work at a bank as a backend engineer.");
        ask(newChat(false), "What is 1234 times 5678?");
        assertThat(queued()).isZero();

        ask(newChat(false), "I work at a bank as a backend engineer.");
        setMemory(false);
        while (jobs.runNext()) {}
        assertThat(memories().<List<?>>at("$")).isEmpty();
        ask(newChat(false), "I work at a bank as a backend engineer.");
        assertThat(queued()).isZero();
    }

    @Test
    void aFailedSuggestionDoesNotAffectTheChat() {
        String chat = newChat(false);
        ask(chat, "I work at a bank as a backend engineer.");
        willThrow(new ApiException(ErrorCode.MODEL_UNAVAILABLE, "down")).given(gateway).stream(any(), any(), any());
        while (jobs.runNext()) {}
        assertThat(answerText(chat)).isEqualTo("Done.");
        assertThat(memories().<List<?>>at("$")).isEmpty();
        assertThat(jdbc.sql("SELECT attempts FROM jobs WHERE type = 'extract_memory_candidates'").query(Integer.class).single()).isOne();
    }

    @Test
    void aMemoryOutlivesItsChat_withoutTheLink() {
        String chat = newChat(false);
        ask(chat, "Remember that I deploy on Fridays");
        assertThat(browser.delete("/conversations/" + chat).status()).isEqualTo(204);
        Browser.Reply list = memories();
        assertThat(list.<List<String>>at("$[*].content")).containsExactly("I deploy on Fridays.");
        assertThat(list.<Object>at("$[0].source")).isNull();
    }

    @Test
    void anotherUsersMemoriesStayTheirs() {
        add("Deploys kubernetes releases on Fridays.");
        Browser other = Browser.signedIn(mvc);
        assertThat(listOf(other).<List<?>>at("$")).isEmpty();
        String chat = other.post("/conversations", "{}").expect(201, "Conversation").at("$.id");
        String generation = other.post("/conversations/" + chat + "/messages",
                        "{\"clientMessageId\":\"%s\",\"text\":\"When should I deploy kubernetes releases?\"}".formatted(UUID.randomUUID()))
                .expect(202, "SendMessageAccepted")
                .at("$.generationId");
        assertThat(other.get("/generations/" + generation + "/events").body()).contains("generation_completed");
        assertThat(lastPrompt()).doesNotContain("<memories>");
        assertThat(other.delete("/memories").status()).isEqualTo(204);
        assertThat(memories().<List<?>>at("$")).hasSize(1);
    }
}
