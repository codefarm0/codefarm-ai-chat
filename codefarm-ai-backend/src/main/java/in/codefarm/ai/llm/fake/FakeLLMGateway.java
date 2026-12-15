package in.codefarm.ai.llm.fake;

import in.codefarm.ai.llm.FinishReason;
import in.codefarm.ai.llm.LLMEvent;
import in.codefarm.ai.llm.LLMEvent.ContentDelta;
import in.codefarm.ai.llm.LLMEvent.Finished;
import in.codefarm.ai.llm.LLMEvent.ThinkingDelta;
import in.codefarm.ai.llm.LLMGateway;
import in.codefarm.ai.llm.LLMMessage;
import in.codefarm.ai.llm.LLMRequest;
import in.codefarm.ai.llm.ModelCapability;
import java.util.function.Consumer;
import org.springframework.stereotype.Component;

/** Stands in for Ollama until Milestone 2. It types out a fixed reply, and says that it is one. */
@Component
class FakeLLMGateway implements LLMGateway {

    private static final String THINKING = "This is where a reasoning model thinks before it answers.";

    private static final String REPLY = """
            This is a **stubbed reply** from Spring Boot. No model has read your message yet.

            What is already real:

            - Your message and this reply are saved in Postgres.
            - The words arrive as numbered events, so a refresh continues where it stopped.
            - This chat now has %d of your messages, and the latest is %d characters long.

            Real answers come from `%s` in Milestone 2.""";

    private final FakeLLMProperties properties;

    FakeLLMGateway(FakeLLMProperties properties) {
        this.properties = properties;
    }

    @Override
    public void stream(LLMRequest request, Consumer<LLMEvent> onEvent) {
        int tokens = 0;
        if (request.model().can(ModelCapability.THINKING)) {
            for (String word : words(THINKING)) {
                pause();
                onEvent.accept(new ThinkingDelta(word));
                tokens++;
            }
        }
        long questions = request.messages().stream().filter(m -> m.role() == LLMMessage.Role.USER).count();
        String reply = REPLY.formatted(questions, request.messages().getLast().text().length(), request.model().runtimeModel());
        for (String word : words(reply)) {
            pause();
            onEvent.accept(new ContentDelta(word));
            tokens++;
        }
        onEvent.accept(new Finished(FinishReason.STOP, request.estimatedPromptTokens(), tokens));
    }

    /** Each word keeps the space after it. */
    private static String[] words(String text) {
        return text.split("(?<=\\s)(?=\\S)");
    }

    private void pause() {
        try {
            Thread.sleep(properties.wordDelay());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("Interrupted while answering", e);
        }
    }
}
