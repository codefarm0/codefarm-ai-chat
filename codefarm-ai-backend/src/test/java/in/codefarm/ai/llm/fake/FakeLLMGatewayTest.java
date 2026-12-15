package in.codefarm.ai.llm.fake;

import static org.assertj.core.api.Assertions.assertThat;

import in.codefarm.ai.llm.FinishReason;
import in.codefarm.ai.llm.LLMEvent;
import in.codefarm.ai.llm.LLMMessage;
import in.codefarm.ai.llm.LLMRequest;
import in.codefarm.ai.llm.Model;
import in.codefarm.ai.llm.ModelCapability;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;
import org.junit.jupiter.api.Test;

class FakeLLMGatewayTest {

    private static List<LLMEvent> answer(Set<ModelCapability> capabilities) {
        Model model = new Model("m", "M", "some-model:7b", capabilities, 16384, 2048, true);
        List<LLMEvent> events = new ArrayList<>();
        new FakeLLMGateway(new FakeLLMProperties(Duration.ZERO))
                .stream(new LLMRequest(model, List.of(new LLMMessage(LLMMessage.Role.USER, "Hello"))), events::add);
        return events;
    }

    @Test
    void saysThatItIsStubbed_wordByWord() {
        List<LLMEvent> events = answer(Set.of(ModelCapability.COMPLETION));
        String text = events.stream()
                .filter(LLMEvent.ContentDelta.class::isInstance)
                .map(e -> ((LLMEvent.ContentDelta) e).text())
                .collect(Collectors.joining());
        assertThat(text).contains("stubbed reply", "5 characters", "`some-model:7b`");
        assertThat(events).hasSizeGreaterThan(30).noneMatch(LLMEvent.ThinkingDelta.class::isInstance);
        assertThat(events.getLast()).isInstanceOfSatisfying(LLMEvent.Finished.class,
                f -> assertThat(f.reason()).isEqualTo(FinishReason.STOP));
    }

    @Test
    void thinksFirstWhenTheModelCan() {
        assertThat(answer(Set.of(ModelCapability.THINKING)).getFirst()).isInstanceOf(LLMEvent.ThinkingDelta.class);
    }
}
