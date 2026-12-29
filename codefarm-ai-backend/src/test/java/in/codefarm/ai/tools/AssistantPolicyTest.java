package in.codefarm.ai.tools;

import static org.assertj.core.api.Assertions.assertThat;

import in.codefarm.ai.support.PostgresTest;
import java.util.List;
import org.junit.jupiter.api.Test;

/** An assistant can't exceed its tool policy (Milestone 11): tools it doesn't list are never offered, and refused if asked for. */
@PostgresTest
class AssistantPolicyTest extends ToolLoopTest {

    private static final String TUTOR = "00000000-0000-4000-8000-0000000000e1";
    private static final String COACH = "00000000-0000-4000-8000-0000000000e2";

    private String ownAssistant(String tools) {
        return browser.post("/assistants", "{\"name\":\"Maths\",\"instructions\":\"Check sums.\",\"allowedTools\":%s}".formatted(tools))
                .expect(201, "Assistant")
                .at("$.id");
    }

    private void answerAs(String assistantId) {
        chat = newChat("{\"assistantId\":\"%s\"}".formatted(assistantId));
    }

    @Test
    void onlyTheListedToolsAreOffered() {
        answerAs(ownAssistant("[\"calculator\"]"));
        events(send("What is 2 + 2?"));
        assertThat(requests.getFirst().tools()).extracting(t -> t.name()).containsExactly("calculator");

        answerAs(TUTOR);
        events(send("What is a consumer group?"));
        assertThat(requests.getLast().tools()).extracting(t -> t.name()).containsExactly("document_search");
    }

    @Test
    void anAssistantWithoutToolsGetsNoneAndNoToolInstructions() {
        answerAs(COACH);
        events(send("Let's design a URL shortener"));
        assertThat(requests.getFirst().tools()).isEmpty();
        assertThat(requests.getFirst().messages().getFirst().text()).doesNotContain("You can call tools.");
    }

    @Test
    void aToolOutsideThePolicyIsRefused_andRecorded() {
        answerAs(ownAssistant("[\"calculator\"]"));
        rounds.add(asks("current_time", "{}"));
        rounds.add(says("I can't tell the time here."));
        events(send("What time is it?"));

        String executionId = answer().<List<String>>at("$.messages[1].content[?(@.type=='tool_call')].executionId").getFirst();
        assertThat(answer().<List<String>>at("$.messages[1].content[?(@.type=='tool_call')].status")).containsExactly("failed");
        assertThat(audit(executionId)).containsEntry("name", "current_time").containsEntry("status", "FAILED")
                .containsEntry("error_code", "NOT_ALLOWED");
        assertThat(toolMessages(requests.get(1))).singleElement()
                .satisfies(m -> assertThat(m.text()).contains("This assistant can't use \"current_time\""));
    }

    @Test
    void theGeneralAssistantKeepsEveryTool() {
        events(send("What is 2 + 2?"));
        assertThat(requests.getFirst().tools()).extracting(t -> t.name())
                .containsExactly("calculator", "current_time", "document_search", "model_info", "save_note");
    }

    @Test
    void switchingTheAssistantChangesTheToolsOfTheNextAnswer() {
        events(send("What is 2 + 2?"));
        browser.patch("/conversations/" + chat, "{\"assistantId\":\"%s\"}".formatted(COACH)).expect(200, "Conversation");
        events(send("And now?"));
        assertThat(requests.getLast().tools()).isEmpty();
        browser.patch("/conversations/" + chat, "{\"assistantId\":null}").expect(200, "Conversation");
        events(send("And now?"));
        assertThat(requests.getLast().tools()).hasSize(5);
    }
}
