package in.codefarm.ai.jobs.entity;

import java.util.Map;
import java.util.UUID;

/** @param attempts how often it was started, this time included. Also tells apart two runs of one job. */
public record JobEntity(UUID id, String type, Map<String, String> payload, int attempts, int maxAttempts) {

    public boolean isLastAttempt() {
        return attempts >= maxAttempts;
    }
}
