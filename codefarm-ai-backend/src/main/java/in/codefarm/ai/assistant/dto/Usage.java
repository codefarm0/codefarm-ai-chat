package in.codefarm.ai.assistant.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Duration;
import java.time.Instant;

@JsonInclude(JsonInclude.Include.NON_NULL)
public record Usage(
        int promptTokens,
        int completionTokens,
        Integer estimatedPromptTokens,
        Long timeToFirstTokenMs,
        Long totalDurationMs,
        Double tokensPerSecond) {

    /** Over less time than this, a speed would be noise. */
    private static final Duration MIN_MEASURED = Duration.ofMillis(250);

    /** The time to the first token counts from when the answer started, not from when it was queued. */
    public static Usage of(
            int promptTokens, int completionTokens, Integer estimate, Instant startedAt, Instant firstTokenAt, Instant completedAt) {
        Duration writing = firstTokenAt == null ? Duration.ZERO : Duration.between(firstTokenAt, completedAt);
        return new Usage(
                promptTokens,
                completionTokens,
                estimate,
                firstTokenAt == null ? null : Duration.between(startedAt, firstTokenAt).toMillis(),
                Duration.between(startedAt, completedAt).toMillis(),
                writing.compareTo(MIN_MEASURED) < 0 ? null : Math.round(completionTokens * 10_000.0 / writing.toMillis()) / 10.0);
    }
}
