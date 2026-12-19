package in.codefarm.ai.projects;

import static org.assertj.core.api.Assertions.assertThat;

import in.codefarm.ai.support.Browser;
import in.codefarm.ai.support.PostgresTest;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.web.servlet.assertj.MockMvcTester;

@PostgresTest
class ProjectsTest {

    @Autowired MockMvcTester mvc;

    private Browser browser;

    @BeforeEach
    void setUp() {
        browser = Browser.signedIn(mvc);
    }

    private String create(String json) {
        return browser.post("/projects", json).expect(201, "Project").at("$.id");
    }

    @Test
    void aProjectIsCreatedChangedListedByNameAndDeleted() {
        String spring = create("{\"name\":\"  spring AI \",\"instructions\":\" Prefer Java records. \"}");
        create("{\"name\":\"Interview prep\"}");
        Browser.Reply read = browser.get("/projects/" + spring).expect(200, "Project");
        assertThat(read.<String>at("$.name")).isEqualTo("spring AI");
        assertThat(read.<String>at("$.instructions")).isEqualTo("Prefer Java records.");
        assertThat(browser.get("/projects").<List<String>>at("$[*].name")).containsExactly("Interview prep", "spring AI");

        Browser.Reply changed = browser.patch("/projects/" + spring, "{\"instructions\":\"\"}").expect(200, "Project");
        assertThat(changed.<String>at("$.name")).as("what isn't sent stays").isEqualTo("spring AI");
        assertThat(changed.<String>at("$.instructions")).isEmpty();

        assertThat(browser.delete("/projects/" + spring).status()).isEqualTo(204);
        browser.get("/projects/" + spring).expectProblem(404, "NOT_FOUND");
        browser.delete("/projects/" + spring).expectProblem(404, "NOT_FOUND");
    }

    @Test
    void namesAndInstructionsAreChecked() {
        browser.post("/projects", "{}").expectProblem(400, "VALIDATION_FAILED");
        browser.post("/projects", "{\"name\":\"   \"}").expectProblem(400, "VALIDATION_FAILED");
        browser.post("/projects", "{\"name\":\"%s\"}".formatted("x".repeat(81))).expectProblem(400, "VALIDATION_FAILED");
        browser.post("/projects", "{\"name\":\"P\",\"instructions\":\"%s\"}".formatted("x".repeat(4001))).expectProblem(400, "VALIDATION_FAILED");
        String id = create("{\"name\":\"P\"}");
        browser.patch("/projects/" + id, "{}").expectProblem(400, "VALIDATION_FAILED");
        browser.patch("/projects/" + id, "{\"name\":\" \"}").expectProblem(400, "VALIDATION_FAILED");
    }

    @Test
    void chatsGoInAndOut_andStayWhenTheProjectIsDeleted() {
        String project = create("{\"name\":\"P\"}");
        String inside = browser.post("/conversations", "{\"projectId\":\"%s\"}".formatted(project)).expect(201, "Conversation").at("$.id");
        String outside = browser.post("/conversations", "{}").expect(201, "Conversation").at("$.id");
        browser.post("/conversations/" + inside + "/messages", "{\"clientMessageId\":\"%s\",\"text\":\"Hi\"}".formatted(UUID.randomUUID()));
        assertThat(browser.get("/conversations/" + inside).expect(200, "Conversation").<String>at("$.projectId")).isEqualTo(project);

        browser.patch("/conversations/" + outside, "{\"projectId\":\"%s\"}".formatted(project)).expect(200, "Conversation");
        assertThat(browser.get("/conversations?projectId=" + project).expect(200, "ConversationPage").<List<String>>at("$.items[*].id"))
                .containsExactlyInAnyOrder(inside, outside);
        browser.patch("/conversations/" + outside, "{\"projectId\":null}").expect(200, "Conversation");
        assertThat(browser.get("/conversations?projectId=" + project).<List<String>>at("$.items[*].id")).containsExactly(inside);

        browser.delete("/projects/" + project);
        Browser.Reply kept = browser.get("/conversations/" + inside).expect(200, "Conversation");
        assertThat(kept.<Object>at("$.projectId")).isNull();
    }

    @Test
    void anotherUsersProjectCannotBeUsed() {
        String theirs = create("{\"name\":\"Theirs\",\"instructions\":\"secret\"}");
        Browser other = Browser.signedIn(mvc);
        other.post("/conversations", "{\"projectId\":\"%s\"}".formatted(theirs)).expectProblem(400, "VALIDATION_FAILED");
        String chat = other.post("/conversations", "{}").expect(201, "Conversation").at("$.id");
        other.patch("/conversations/" + chat, "{\"projectId\":\"%s\"}".formatted(theirs)).expectProblem(400, "VALIDATION_FAILED");
        other.upload("/documents?projectId=" + theirs, "a.md", new byte[] {'a'}).expectProblem(400, "VALIDATION_FAILED");
        other.get("/documents?projectId=" + theirs).expectProblem(400, "VALIDATION_FAILED");
        assertThat(other.get("/projects").<List<?>>at("$")).isEmpty();
    }
}
