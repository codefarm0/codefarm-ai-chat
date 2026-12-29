package in.codefarm.ai.assistants;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.BDDMockito.given;
import static org.mockito.BDDMockito.willAnswer;

import in.codefarm.ai.contract.OpenApiContract;
import in.codefarm.ai.llm.Cancellation;
import in.codefarm.ai.llm.EmbeddingGateway;
import in.codefarm.ai.llm.FinishReason;
import in.codefarm.ai.llm.LLMEvent;
import in.codefarm.ai.llm.LLMGateway;
import in.codefarm.ai.llm.LLMRequest;
import in.codefarm.ai.support.Browser;
import in.codefarm.ai.support.FakeEmbeddings;
import in.codefarm.ai.support.PostgresTest;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.function.Consumer;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import tools.jackson.databind.json.JsonMapper;

@PostgresTest
class AssistantsTest {

    private static final JsonMapper JSON = new JsonMapper();
    private static final String TUTOR = "00000000-0000-4000-8000-0000000000e1";
    private static final String COACH = "00000000-0000-4000-8000-0000000000e2";

    @Autowired MockMvcTester mvc;
    @Autowired JdbcClient jdbc;
    @MockitoBean LLMGateway gateway;
    @MockitoBean EmbeddingGateway embeddings;

    private final List<LLMRequest> requests = new CopyOnWriteArrayList<>();
    private Browser browser;

    @BeforeEach
    void setUp() {
        browser = Browser.signedIn(mvc);
        given(embeddings.model()).willReturn("fake");
        willAnswer(call -> FakeEmbeddings.of(call.<String>getArgument(0))).given(embeddings).embedQuestion(any());
        willAnswer(call -> {
            requests.add(call.getArgument(0));
            Consumer<LLMEvent> out = call.getArgument(2);
            out.accept(new LLMEvent.ContentDelta("Done."));
            if (!call.<Cancellation>getArgument(1).isCancelled()) {
                out.accept(new LLMEvent.Finished(FinishReason.STOP, 100, 5));
            }
            return null;
        }).given(gateway).stream(any(), any(), any());
    }

    private Browser.Reply list(Browser user) {
        Browser.Reply reply = user.get("/assistants");
        assertThat(reply.status()).isEqualTo(200);
        for (Object a : reply.<List<Object>>at("$")) {
            OpenApiContract.assertMatches("Assistant", JSON.writeValueAsString(a));
        }
        return reply;
    }

    private String create(String json) {
        return browser.post("/assistants", json).expect(201, "Assistant").at("$.id");
    }

    private String chatWith(String json) {
        return browser.post("/conversations", json).expect(201, "Conversation").at("$.id");
    }

    /** Sends a message and waits for the answer. Returns the generation. */
    private Browser.Reply ask(String chat, String text) {
        String generation = browser.post("/conversations/" + chat + "/messages",
                        "{\"clientMessageId\":\"%s\",\"text\":\"%s\"}".formatted(UUID.randomUUID(), text))
                .expect(202, "SendMessageAccepted")
                .at("$.generationId");
        assertThat(browser.get("/generations/" + generation + "/events").body()).contains("generation_completed");
        return browser.get("/generations/" + generation).expect(200, "Generation");
    }

    private String systemPrompt() {
        return requests.getLast().messages().getFirst().text();
    }

    private static String prompt(String name) throws Exception {
        return new ClassPathResource("prompts/" + name + ".md").getContentAsString(java.nio.charset.StandardCharsets.UTF_8).strip();
    }

    // ---------- Managing assistants ----------

    @Test
    void builtInOnesComeFirst_thenYourOwnByName() throws Exception {
        create("{\"name\":\"Zed\",\"instructions\":\"Be Zed.\"}");
        create("{\"name\":\"alpha\",\"instructions\":\"Be alpha.\"}");
        Browser.Reply all = list(browser);
        assertThat(all.<List<String>>at("$[*].name")).containsExactly("Interview Coach", "Tutor", "alpha", "Zed");
        assertThat(all.<List<Boolean>>at("$[*].builtIn")).containsExactly(true, true, false, false);
        assertThat(all.<String>at("$[1].instructions")).isEqualTo(prompt("tutor@v1"));
        assertThat(all.<List<String>>at("$[1].allowedTools")).containsExactly("document_search");
        assertThat(list(Browser.signedIn(mvc)).<List<String>>at("$[*].name")).containsExactly("Interview Coach", "Tutor");
    }

    @Test
    void yourOwnCanBeCreatedChangedAndDeleted() {
        Browser.Reply created = browser.post("/assistants", """
                {"name":"  Java reviewer ","description":"Reviews Java.","instructions":"List bugs first.",
                 "defaultModelId":"mistral","allowedTools":["web_search","read_page"]}""").expect(201, "Assistant");
        String id = created.at("$.id");
        assertThat(created.<String>at("$.name")).isEqualTo("Java reviewer");
        assertThat(created.<String>at("$.defaultModelId")).isEqualTo("mistral");
        assertThat(created.<List<String>>at("$.allowedTools")).containsExactly("web_search", "read_page");

        Browser.Reply changed = browser.patch("/assistants/" + id, "{\"defaultModelId\":null,\"allowedTools\":[]}").expect(200, "Assistant");
        assertThat(changed.<String>at("$.defaultModelId")).isNull();
        assertThat(changed.<List<String>>at("$.allowedTools")).isEmpty();
        assertThat(changed.<String>at("$.instructions")).isEqualTo("List bugs first.");
        assertThat(browser.get("/assistants/" + id).expect(200, "Assistant").body()).isEqualTo(changed.body());

        assertThat(browser.delete("/assistants/" + id).status()).isEqualTo(204);
        browser.get("/assistants/" + id).expectProblem(404, "NOT_FOUND");
    }

    @Test
    void wrongValuesChangeNothing() {
        browser.post("/assistants", "{\"name\":\" \",\"instructions\":\"x\"}").expectProblem(400, "VALIDATION_FAILED");
        browser.post("/assistants", "{\"name\":\"A\",\"instructions\":\"\"}").expectProblem(400, "VALIDATION_FAILED");
        browser.post("/assistants", "{\"name\":\"A\",\"instructions\":\"x\",\"allowedTools\":[\"rm_rf\"]}").expectProblem(400, "VALIDATION_FAILED");
        browser.post("/assistants", "{\"name\":\"A\",\"instructions\":\"x\",\"allowedTools\":[\"demo__echo\"]}").expectProblem(400, "VALIDATION_FAILED");
        browser.post("/assistants", "{\"name\":\"A\",\"instructions\":\"x\",\"allowedTools\":[\"calculator\",\"calculator\"]}")
                .expectProblem(400, "VALIDATION_FAILED");
        browser.post("/assistants", "{\"name\":\"A\",\"instructions\":\"x\",\"defaultModelId\":\"gpt\"}").expectProblem(400, "MODEL_NOT_FOUND");
        String id = create("{\"name\":\"A\",\"instructions\":\"x\"}");
        browser.patch("/assistants/" + id, "{}").expectProblem(400, "VALIDATION_FAILED");
        browser.patch("/assistants/" + id, "{\"name\":\"%s\"}".formatted("n".repeat(61))).expectProblem(400, "VALIDATION_FAILED");
        assertThat(browser.get("/assistants/" + id).<String>at("$.name")).isEqualTo("A");
    }

    @Test
    void builtInOnesCantBeChanged_andOtherUsersOnesCantBeSeen() {
        browser.patch("/assistants/" + TUTOR, "{\"name\":\"Mine\"}").expectProblem(403, "FORBIDDEN");
        browser.delete("/assistants/" + TUTOR).expectProblem(403, "FORBIDDEN");
        browser.get("/assistants/" + TUTOR).expect(200, "Assistant");

        String id = create("{\"name\":\"Private\",\"instructions\":\"x\"}");
        Browser other = Browser.signedIn(mvc);
        other.get("/assistants/" + id).expectProblem(404, "NOT_FOUND");
        other.patch("/assistants/" + id, "{\"name\":\"Taken\"}").expectProblem(404, "NOT_FOUND");
        other.delete("/assistants/" + id).expectProblem(404, "NOT_FOUND");
        other.post("/conversations", "{\"assistantId\":\"%s\"}".formatted(id)).expectProblem(400, "VALIDATION_FAILED");
        assertThat(browser.get("/assistants/" + id).<String>at("$.name")).isEqualTo("Private");
    }

    // ---------- Chats with an assistant ----------

    @Test
    void theModelIsPickedThenTheAssistantsThenTheUsersDefault() {
        String reviewer = create("{\"name\":\"R\",\"instructions\":\"x\",\"defaultModelId\":\"mistral\"}");
        assertThat(browser.post("/conversations", "{\"assistantId\":\"%s\"}".formatted(reviewer)).expect(201, "Conversation")
                .<String>at("$.defaultModelId")).isEqualTo("mistral");
        assertThat(browser.post("/conversations", "{\"assistantId\":\"%s\",\"modelId\":\"llama3.1-8b\"}".formatted(reviewer))
                .expect(201, "Conversation").<String>at("$.defaultModelId")).isEqualTo("llama3.1-8b");
        Browser.Reply tutor = browser.post("/conversations", "{\"assistantId\":\"%s\"}".formatted(TUTOR)).expect(201, "Conversation");
        assertThat(tutor.<String>at("$.defaultModelId")).isEqualTo("qwen2.5-7b");
        assertThat(tutor.<String>at("$.assistantId")).isEqualTo(TUTOR);
        browser.post("/conversations", "{\"assistantId\":\"%s\"}".formatted(UUID.randomUUID())).expectProblem(400, "VALIDATION_FAILED");
    }

    @Test
    void aBuiltInAssistantAnswersWithItsPrompt_andIsRecorded() throws Exception {
        Browser.Reply generation = ask(chatWith("{\"assistantId\":\"%s\"}".formatted(TUTOR)), "What is a consumer group?");
        assertThat(systemPrompt()).startsWith(prompt("general@v1") + "\n\n" + prompt("tutor@v1"));
        assertThat(generation.<String>at("$.assistantId")).isEqualTo(TUTOR);
        assertThat(generation.<String>at("$.promptVersion")).startsWith("system/general@v1+assistant/tutor@v1");
    }

    @Test
    void yourOwnAssistantsInstructionsAreMarkedAsYours() {
        String id = create("{\"name\":\"Pirate\",\"instructions\":\"Talk like a pirate.\"}");
        Browser.Reply generation = ask(chatWith("{\"assistantId\":\"%s\"}".formatted(id)), "Hello");
        assertThat(systemPrompt()).contains("In this chat you are \"Pirate\"")
                .contains("<assistant_instructions>\nTalk like a pirate.\n</assistant_instructions>");
        assertThat(generation.<String>at("$.promptVersion")).startsWith("system/general@v1+assistant/custom");
    }

    @Test
    void switchingKeepsTheModel_andDeletingLeavesTheGeneralAssistant() {
        String chat = chatWith("{\"modelId\":\"mistral\"}");
        String id = create("{\"name\":\"R\",\"instructions\":\"Review.\",\"defaultModelId\":\"llama3.1-8b\"}");
        Browser.Reply switched = browser.patch("/conversations/" + chat, "{\"assistantId\":\"%s\"}".formatted(id)).expect(200, "Conversation");
        assertThat(switched.<String>at("$.assistantId")).isEqualTo(id);
        assertThat(switched.<String>at("$.defaultModelId")).isEqualTo("mistral");
        assertThat(ask(chat, "Hi").<String>at("$.assistantId")).isEqualTo(id);

        assertThat(browser.delete("/assistants/" + id).status()).isEqualTo(204);
        assertThat(browser.get("/conversations/" + chat).expect(200, "Conversation").<String>at("$.assistantId")).isNull();
        Browser.Reply after = ask(chat, "Hi again");
        assertThat(after.<String>at("$.assistantId")).isNull();
        assertThat(systemPrompt()).doesNotContain("assistant_instructions");
        browser.patch("/conversations/" + chat, "{\"assistantId\":\"not-a-uuid\"}").expectProblem(400, "VALIDATION_FAILED");
    }
}
