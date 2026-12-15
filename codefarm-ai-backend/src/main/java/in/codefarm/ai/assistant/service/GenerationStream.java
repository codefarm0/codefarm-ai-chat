package in.codefarm.ai.assistant.service;

import in.codefarm.ai.assistant.dto.EventPayload;
import in.codefarm.ai.assistant.dto.GenerationEvent;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

/**
 * The numbered events of one answer, from the first to the last. One thread writes. Any number
 * of readers follow at their own pace, and can start again from any event.
 */
public class GenerationStream {

    /** @param ended true if nothing comes after these events */
    public record Batch(List<GenerationEvent> events, boolean ended) {}

    private final List<GenerationEvent> events = new ArrayList<>();
    private Instant endedAt;

    synchronized void publish(String name, EventPayload data) {
        if (endedAt != null) {
            throw new IllegalStateException("The stream has ended");
        }
        events.add(new GenerationEvent(events.size() + 1L, name, data));
        notifyAll();
    }

    synchronized void end(String name, EventPayload data) {
        publish(name, data);
        endedAt = Instant.now();
    }

    synchronized boolean endedBefore(Instant time) {
        return endedAt != null && endedAt.isBefore(time);
    }

    /** Everything after the given event. Waits for the next one if there is nothing yet; empty after {@code maxWait}. */
    public synchronized Batch after(long lastEventId, Duration maxWait) throws InterruptedException {
        long deadline = System.nanoTime() + maxWait.toNanos();
        while (events.size() <= lastEventId && endedAt == null) {
            long remaining = Duration.ofNanos(deadline - System.nanoTime()).toMillis();
            if (remaining <= 0) {
                break;
            }
            wait(remaining);
        }
        int from = (int) Math.clamp(lastEventId, 0, events.size());
        return new Batch(List.copyOf(events.subList(from, events.size())), endedAt != null);
    }
}
