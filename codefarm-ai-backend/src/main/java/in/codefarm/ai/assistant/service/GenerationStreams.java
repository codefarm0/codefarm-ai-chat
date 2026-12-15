package in.codefarm.ai.assistant.service;

import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.stereotype.Component;

/** The streams of running answers, in memory. An ended one is kept for a while for clients that reconnect late. */
@Component
class GenerationStreams {

    private static final Duration KEPT_AFTER_END = Duration.ofMinutes(5);

    private final Map<UUID, GenerationStream> streams = new ConcurrentHashMap<>();

    GenerationStream open(UUID generationId) {
        Instant limit = Instant.now().minus(KEPT_AFTER_END);
        streams.values().removeIf(stream -> stream.endedBefore(limit));
        GenerationStream stream = new GenerationStream();
        streams.put(generationId, stream);
        return stream;
    }

    Optional<GenerationStream> find(UUID generationId) {
        return Optional.ofNullable(streams.get(generationId));
    }
}
