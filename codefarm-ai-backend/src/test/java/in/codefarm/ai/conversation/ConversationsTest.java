package in.codefarm.ai.conversation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.BDDMockito.given;

import in.codefarm.ai.contract.OpenApiContract;
import in.codefarm.ai.conversation.service.TemporaryChatCleanup;
import in.codefarm.ai.llm.ModelRuntime;
import in.codefarm.ai.support.Browser;
import in.codefarm.ai.support.PostgresTest;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import tools.jackson.databind.json.JsonMapper;

@PostgresTest
class ConversationsTest {

    @Autowired MockMvcTester mvc;
    @Autowired JdbcClient jdbc;
    @Autowired TemporaryChatCleanup cleanup;
    @MockitoBean ModelRuntime runtime;
    private Browser browser;

    @BeforeEach
    void signIn() {
        given(runtime.installedModels()).willReturn(Optional.empty());
        browser = Browser.signedIn(mvc);
    }

    private String create(String json) {
        return browser.post("/conversations", json).expect(201, "Conversation").at("$.id");
    }

    @Test
    void modelsComeFromTheCatalog() {
        Browser.Reply models = browser.get("/models");
        assertThat(models.status()).isEqualTo(200);
        List<Object> all = models.at("$");
        for (int i = 0; i < all.size(); i++) {
            OpenApiContract.assertMatches("Model", JsonMapper.shared().writeValueAsString(all.get(i)));
        }
        assertThat(models.<List<String>>at("$[?(@.isDefault == true)].id")).containsExactly("qwen2.5-7b");
        assertThat(models.<List<List<String>>>at("$[?(@.id == 'deepseek-r1')].capabilities").getFirst())
                .containsExactlyInAnyOrder("completion", "thinking");
    }

    @Test
    void aModelThatIsNotInstalledIsMarked_unlessOllamaIsSilent() {
        given(runtime.installedModels()).willReturn(Optional.of(Set.of("qwen2.5:7b", "nomic-embed-text:latest")));
        assertThat(browser.get("/models").<List<String>>at("$[?(@.available == true)].id")).containsExactly("qwen2.5-7b");
        given(runtime.installedModels()).willReturn(Optional.empty());
        assertThat(browser.get("/models").<List<String>>at("$[?(@.available == true)].id")).hasSize(4);
    }

    @Test
    void aNewChatHasDefaults_andAnEmptyThread() {
        Browser.Reply chat = browser.post("/conversations", "{}").expect(201, "Conversation");
        assertThat(chat.<String>at("$.title")).isEqualTo("New chat");
        assertThat(chat.<String>at("$.defaultModelId")).isEqualTo("qwen2.5-7b");
        String id = chat.at("$.id");
        assertThat(browser.get("/conversations/" + id).expect(200, "Conversation").body()).isEqualTo(chat.body());
        assertThat(browser.get("/conversations/" + id + "/messages").expect(200, "MessageThread").<List<?>>at("$.messages")).isEmpty();
    }

    @Test
    void whatIsNotBuiltYetIsRefusedClearly() {
        browser.post("/conversations", "{\"modelId\":\"gpt\"}").expectProblem(400, "MODEL_NOT_FOUND");
        assertThat(browser.post("/conversations", "{\"projectId\":\"%s\"}".formatted(UUID.randomUUID()))
                        .expectProblem(400, "VALIDATION_FAILED").<String>at("$.detail"))
                .isEqualTo("Projects aren't available yet.");
        browser.post("/conversations", "{\"assistantId\":\"%s\"}".formatted(UUID.randomUUID()))
                .expectProblem(400, "VALIDATION_FAILED");
    }

    @Test
    void theListIsPaged_newestFirst_evenWhenTimesAreEqual() {
        List<String> created = new ArrayList<>();
        for (int i = 0; i < 5; i++) {
            created.add(create("{\"title\":\"Chat %d\"}".formatted(i)));
        }
        create("{\"isTemporary\":true}");
        jdbc.sql("UPDATE conversations SET updated_at = '2026-01-01' WHERE id IN (:ids)")
                .param("ids", created.subList(1, 4).stream().map(UUID::fromString).toList()).update();

        List<String> seen = new ArrayList<>();
        String cursor = null;
        int pages = 0;
        do {
            Browser.Reply page = browser.get("/conversations?limit=2" + (cursor == null ? "" : "&cursor=" + cursor))
                    .expect(200, "ConversationPage");
            seen.addAll(page.<List<String>>at("$.items[*].id"));
            cursor = page.at("$.nextCursor");
            pages++;
        } while (cursor != null);

        assertThat(pages).isEqualTo(3);
        assertThat(seen).containsExactlyInAnyOrderElementsOf(created);
        assertThat(seen.subList(0, 2)).containsExactly(created.get(4), created.get(0));
    }

    @Test
    void aChatIsRenamedArchivedAndRestored() {
        String id = create("{}");
        Browser.Reply renamed = browser.patch("/conversations/" + id, "{\"title\":\"  My notes \"}").expect(200, "Conversation");
        assertThat(renamed.<String>at("$.title")).isEqualTo("My notes");
        assertThat(renamed.<String>at("$.titleSource")).isEqualTo("user");

        Browser.Reply archived = browser.patch("/conversations/" + id, "{\"status\":\"archived\"}").expect(200, "Conversation");
        assertThat(archived.<String>at("$.title")).isEqualTo("My notes");
        assertThat(browser.get("/conversations").<List<?>>at("$.items")).isEmpty();
        assertThat(browser.get("/conversations?status=archived").<List<String>>at("$.items[*].id")).containsExactly(id);
        browser.patch("/conversations/" + id, "{\"status\":\"active\"}").expect(200, "Conversation");
        assertThat(browser.get("/conversations").<List<String>>at("$.items[*].id")).containsExactly(id);
    }

    @Test
    void changesAreChecked() {
        String path = "/conversations/" + create("{\"title\":\"Old\"}");
        browser.patch(path, "{}").expectProblem(400, "VALIDATION_FAILED");
        browser.patch(path, "{\"title\":\" \"}").expectProblem(400, "VALIDATION_FAILED");
        browser.patch(path, "{\"title\":\"%s\"}".formatted("x".repeat(201))).expectProblem(400, "VALIDATION_FAILED");
        browser.patch(path, "{\"title\":\"New\",\"defaultModelId\":\"gpt\"}").expectProblem(400, "MODEL_NOT_FOUND");
        browser.patch(path, "{\"projectId\":\"%s\"}".formatted(UUID.randomUUID())).expectProblem(400, "VALIDATION_FAILED");
        browser.patch(path, "{\"projectId\":null}").expect(200, "Conversation");
        assertThat(browser.get(path).<String>at("$.title")).isEqualTo("Old");
    }

    @Test
    void theModelOfAChatIsChanged() {
        String path = "/conversations/" + create("{\"title\":\"Old\"}");
        Browser.Reply changed = browser.patch(path, "{\"defaultModelId\":\"mistral\"}").expect(200, "Conversation");
        assertThat(changed.<String>at("$.defaultModelId")).isEqualTo("mistral");
        assertThat(changed.<String>at("$.title")).isEqualTo("Old");
        assertThat(browser.patch(path, "{\"title\":\"New\"}").<String>at("$.defaultModelId")).isEqualTo("mistral");
    }

    @Test
    void temporaryChatsAreDeletedADayAfterTheirLastMessage() {
        String expired = create("{\"isTemporary\":true}");
        String recent = create("{\"isTemporary\":true}");
        String normal = create("{}");
        age(expired, "24 hours 1 minute");
        age(recent, "23 hours 59 minutes");
        age(normal, "3 years");
        cleanup.deleteExpired();
        browser.get("/conversations/" + expired).expectProblem(404, "NOT_FOUND");
        browser.get("/conversations/" + recent).expect(200, "Conversation");
        browser.get("/conversations/" + normal).expect(200, "Conversation");
    }

    private void age(String chat, String interval) {
        jdbc.sql("UPDATE conversations SET updated_at = now() - CAST(:age AS interval) WHERE id = :id")
                .param("age", interval).param("id", UUID.fromString(chat)).update();
    }

    @Test
    void aDeletedChatIsGone() {
        String id = create("{}");
        assertThat(browser.delete("/conversations/" + id).status()).isEqualTo(204);
        browser.get("/conversations/" + id).expectProblem(404, "NOT_FOUND");
        browser.delete("/conversations/" + id).expectProblem(404, "NOT_FOUND");
    }

    @Test
    void listParametersAreChecked() {
        create("{}");
        assertThat(browser.get("/conversations?status=archived").expect(200, "ConversationPage").<List<?>>at("$.items")).isEmpty();
        assertThat(browser.get("/conversations?projectId=" + UUID.randomUUID()).expect(200, "ConversationPage").<List<?>>at("$.items"))
                .isEmpty();
        browser.get("/conversations?status=deleted").expectProblem(400, "VALIDATION_FAILED");
        browser.get("/conversations?limit=101").expectProblem(400, "VALIDATION_FAILED");
        browser.get("/conversations?cursor=nonsense").expectProblem(400, "VALIDATION_FAILED");
        browser.get("/conversations/not-a-uuid").expectProblem(400, "VALIDATION_FAILED");
    }
}
