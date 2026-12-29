package in.codefarm.ai.memory.dto;

import java.time.Instant;
import java.util.UUID;

/** @param source null if added by hand, or if its chat was deleted */
public record MemoryResponse(
        UUID id, String content, MemoryOrigin origin, MemoryStatus status, Source source, Instant createdAt, Instant updatedAt) {

    public record Source(UUID conversationId, String title) {}
}
