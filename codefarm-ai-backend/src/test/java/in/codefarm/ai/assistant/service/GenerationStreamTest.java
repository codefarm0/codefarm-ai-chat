package in.codefarm.ai.assistant.service;

import static org.assertj.core.api.Assertions.assertThat;

import in.codefarm.ai.assistant.dto.EventPayload.TextDelta;
import in.codefarm.ai.assistant.dto.GenerationEvent;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.Executors;
import java.util.stream.LongStream;
import org.junit.jupiter.api.Test;

class GenerationStreamTest {

    private final GenerationStream stream = new GenerationStream();

    @Test
    void waitsForTheNextEvent_butNotForever() throws Exception {
        assertThat(stream.after(0, Duration.ofMillis(30))).isEqualTo(new GenerationStream.Batch(List.of(), false));
        Thread.startVirtualThread(() -> {
            try {
                Thread.sleep(50);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
            stream.publish("content_delta", new TextDelta("a"));
        });
        assertThat(stream.after(0, Duration.ofSeconds(10)).events()).hasSize(1);
    }

    @Test
    void everyReaderSeesEveryEventOnce_wheneverItJoins() throws Exception {
        int total = 2_000;
        Callable<List<Long>> reader = () -> {
            List<Long> ids = new ArrayList<>();
            while (true) {
                GenerationStream.Batch batch = stream.after(ids.size(), Duration.ofSeconds(10));
                batch.events().stream().map(GenerationEvent::id).forEach(ids::add);
                if (batch.ended()) {
                    return ids;
                }
            }
        };
        try (var threads = Executors.newVirtualThreadPerTaskExecutor()) {
            var early = threads.submit(reader);
            for (int i = 1; i < total / 2; i++) {
                stream.publish("content_delta", new TextDelta("a"));
            }
            var late = threads.submit(reader);
            for (int i = total / 2; i < total; i++) {
                stream.publish("content_delta", new TextDelta("a"));
            }
            stream.end("generation_completed", new TextDelta("end"));
            List<Long> expected = LongStream.rangeClosed(1, total).boxed().toList();
            assertThat(early.get()).isEqualTo(expected);
            assertThat(late.get()).isEqualTo(expected);
        }
    }
}
