package in.codefarm.ai.assistant.service;

import static org.assertj.core.api.Assertions.assertThat;

import in.codefarm.ai.llm.LLMMessage;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;

class HistoryTest {

    /** Questions and answers in turn, each of 10 tokens. */
    private static List<LLMMessage> chat(int messages) {
        List<LLMMessage> chat = new ArrayList<>();
        for (int i = 0; i < messages; i++) {
            chat.add(new LLMMessage(i % 2 == 0 ? LLMMessage.Role.USER : LLMMessage.Role.ASSISTANT, "%02d".formatted(i).repeat(20)));
        }
        return chat;
    }

    @Test
    void aShortChatIsKeptWhole() {
        assertThat(History.fitting(chat(5), 50)).isEqualTo(chat(5));
    }

    @Test
    void theOldestMessagesGoFirst_andItStartsWithAQuestion() {
        assertThat(History.fitting(chat(9), 49)).isEqualTo(chat(9).subList(6, 9));
        assertThat(History.fitting(chat(9), 50)).isEqualTo(chat(9).subList(4, 9));
    }

    @Test
    void theQuestionItselfAlwaysStays() {
        assertThat(History.fitting(chat(3), 1)).isEqualTo(chat(3).subList(2, 3));
    }

    @Test
    void emptyAnswersAreLeftOut() {
        var question = new LLMMessage(LLMMessage.Role.USER, "Hi");
        assertThat(History.fitting(List.of(question, new LLMMessage(LLMMessage.Role.ASSISTANT, ""), question), 100))
                .containsExactly(question, question);
    }
}
