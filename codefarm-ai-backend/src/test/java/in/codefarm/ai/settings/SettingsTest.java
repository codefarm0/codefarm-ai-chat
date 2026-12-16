package in.codefarm.ai.settings;

import static org.assertj.core.api.Assertions.assertThat;

import in.codefarm.ai.support.Browser;
import in.codefarm.ai.support.PostgresTest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.assertj.MockMvcTester;

@PostgresTest
class SettingsTest {

    @Autowired MockMvcTester mvc;
    @Autowired JdbcClient jdbc;
    private Browser browser;

    @BeforeEach
    void signIn() {
        browser = Browser.signedIn(mvc);
    }

    private Browser.Reply change(String json) {
        return browser.patch("/settings", json).expect(200, "UserSettings");
    }

    private String modelOfANewChat() {
        return browser.post("/conversations", "{}").expect(201, "Conversation").at("$.defaultModelId");
    }

    @Test
    void aNewUserHasDefaults() {
        Browser.Reply settings = browser.get("/settings").expect(200, "UserSettings");
        assertThat(settings.<String>at("$.customInstructions")).isEmpty();
        assertThat(settings.<String>at("$.defaultModelId")).isNull();
        assertThat(settings.<Boolean>at("$.memoryEnabled")).isTrue();
        assertThat(browser.get("/settings").body()).isEqualTo(settings.body());
    }

    @Test
    void onlyWhatIsSentChanges() {
        change("{\"customInstructions\":\"  Be brief \",\"defaultModelId\":\"mistral\"}");
        Browser.Reply settings = change("{\"memoryEnabled\":false}");
        assertThat(settings.<String>at("$.customInstructions")).isEqualTo("Be brief");
        assertThat(settings.<String>at("$.defaultModelId")).isEqualTo("mistral");
        assertThat(settings.<Boolean>at("$.memoryEnabled")).isFalse();
        assertThat(browser.get("/settings").body()).isEqualTo(settings.body());
        assertThat(change("{\"defaultModelId\":null}").<String>at("$.defaultModelId")).isNull();
        assertThat(browser.get("/settings").<String>at("$.customInstructions")).isEqualTo("Be brief");
    }

    @Test
    void newChatsUseTheDefaultModel_unlessTheyNameOne() {
        assertThat(modelOfANewChat()).isEqualTo("qwen2.5-7b");
        change("{\"defaultModelId\":\"mistral\"}");
        assertThat(modelOfANewChat()).isEqualTo("mistral");
        assertThat(browser.post("/conversations", "{\"modelId\":\"llama3.1-8b\"}").<String>at("$.defaultModelId")).isEqualTo("llama3.1-8b");
    }

    @Test
    void aModelThatIsNoLongerOfferedFallsBackToTheServersDefault() {
        change("{\"defaultModelId\":\"mistral\"}");
        jdbc.sql("UPDATE models SET is_enabled = false WHERE id = 'mistral'").update();
        try {
            assertThat(modelOfANewChat()).isEqualTo("qwen2.5-7b");
            assertThat(browser.get("/settings").expect(200, "UserSettings").<String>at("$.defaultModelId")).isNull();
        } finally {
            jdbc.sql("UPDATE models SET is_enabled = true WHERE id = 'mistral'").update();
        }
    }

    @Test
    void wrongValuesChangeNothing() {
        change("{\"customInstructions\":\"Be brief\"}");
        String before = browser.get("/settings").body();
        browser.patch("/settings", "{}").expectProblem(400, "VALIDATION_FAILED");
        browser.patch("/settings", "{\"customInstructions\":\"%s\"}".formatted("x".repeat(4001))).expectProblem(400, "VALIDATION_FAILED");
        browser.patch("/settings", "{\"memoryEnabled\":false,\"defaultModelId\":\"gpt\"}").expectProblem(400, "MODEL_NOT_FOUND");
        browser.patch("/settings", "{\"defaultModelId\":7}").expectProblem(400, "VALIDATION_FAILED");
        assertThat(browser.get("/settings").body()).isEqualTo(before);
    }

    @Test
    void settingsBelongToOneUser() {
        change("{\"customInstructions\":\"My secret\",\"defaultModelId\":\"mistral\"}");
        Browser owner = browser;
        String before = owner.get("/settings").body();
        browser = Browser.signedIn(mvc);
        assertThat(browser.get("/settings").body()).doesNotContain("secret");
        assertThat(modelOfANewChat()).isEqualTo("qwen2.5-7b");
        change("{\"customInstructions\":\"Something else\"}");
        assertThat(owner.get("/settings").body()).isEqualTo(before);
        new Browser(mvc).get("/settings").expectProblem(401, "UNAUTHENTICATED");
    }
}
