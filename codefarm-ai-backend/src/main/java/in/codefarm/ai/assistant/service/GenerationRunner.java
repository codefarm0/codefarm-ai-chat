package in.codefarm.ai.assistant.service;

import in.codefarm.ai.assistant.dto.EventPayload;
import in.codefarm.ai.assistant.dto.GenerationEvent;
import in.codefarm.ai.assistant.dto.Usage;
import in.codefarm.ai.assistant.repository.GenerationRepository;
import in.codefarm.ai.common.ApiException;
import in.codefarm.ai.common.ErrorCode;
import in.codefarm.ai.conversation.Conversations;
import in.codefarm.ai.conversation.MessageStatus;
import in.codefarm.ai.llm.LLMEvent;
import in.codefarm.ai.llm.LLMGateway;
import in.codefarm.ai.llm.LLMRequest;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionOperations;

/** Writes answers, each in its own virtual thread. It doesn't matter whether anybody is connected. */
@Component
class GenerationRunner {

    private static final Logger log = LoggerFactory.getLogger(GenerationRunner.class);

    /** How much of an answer a crash can lose. */
    private static final Duration SAVE_INTERVAL = Duration.ofSeconds(1);

    record Job(UUID generationId, UUID answerId, LLMRequest request) {}

    private final LLMGateway gateway;
    private final GenerationStreams streams;
    private final GenerationRepository generations;
    private final Conversations conversations;
    private final TransactionOperations transaction;

    GenerationRunner(
            LLMGateway gateway,
            GenerationStreams streams,
            GenerationRepository generations,
            Conversations conversations,
            TransactionOperations transaction) {
        this.gateway = gateway;
        this.streams = streams;
        this.generations = generations;
        this.conversations = conversations;
        this.transaction = transaction;
    }

    /** Call only after the generation is committed: from here on, other threads look for it. */
    void start(Job job) {
        GenerationStream stream = streams.open(job.generationId());
        stream.publish(GenerationEvent.QUEUED, new EventPayload.Queued(job.generationId(), 0));
        // Log lines of the answer keep the id of the request that asked for it.
        Map<String, String> logContext = MDC.getCopyOfContextMap();
        Thread.ofVirtual().name("generation-" + job.generationId()).start(() -> {
            if (logContext != null) {
                MDC.setContextMap(logContext);
            }
            new Run(job, stream).execute();
        });
    }

    /** The state of one answer while it is written. Used by one thread. */
    private class Run {

        private final Job job;
        private final GenerationStream stream;
        private final AnswerBuilder answer = new AnswerBuilder();
        private final Instant startedAt = now();
        private Instant firstTokenAt;
        private Instant savedAt = startedAt;
        private LLMEvent.Finished finished;

        Run(Job job, GenerationStream stream) {
            this.job = job;
            this.stream = stream;
        }

        void execute() {
            try {
                begin();
                gateway.stream(job.request(), this::onEvent);
                complete();
            } catch (ApiException e) {
                fail(e.code(), e.getMessage());
            } catch (Exception e) {
                log.error("Generation {} failed", job.generationId(), e);
                fail(ErrorCode.INTERNAL, "Something went wrong while answering.");
            }
        }

        private void begin() {
            transaction.executeWithoutResult(tx -> {
                generations.markStarted(job.generationId(), startedAt);
                save(MessageStatus.STREAMING);
            });
            LLMRequest request = job.request();
            stream.publish(GenerationEvent.STARTED, new EventPayload.Started(
                    job.generationId(), request.model().id(), request.model().contextWindow(), request.estimatedPromptTokens()));
        }

        private void onEvent(LLMEvent event) {
            switch (event) {
                case LLMEvent.ThinkingDelta(String text) -> {
                    answer.addReasoning(text);
                    stream.publish(GenerationEvent.THINKING, new EventPayload.TextDelta(text));
                }
                case LLMEvent.ContentDelta(String text) -> {
                    answer.addText(text);
                    stream.publish(GenerationEvent.CONTENT, new EventPayload.TextDelta(text));
                }
                case LLMEvent.Finished f -> {
                    finished = f;
                    return;
                }
            }
            Instant now = now();
            if (firstTokenAt == null) {
                firstTokenAt = now;
            }
            if (Duration.between(savedAt, now).compareTo(SAVE_INTERVAL) >= 0) {
                save(MessageStatus.STREAMING);
                savedAt = now;
            }
        }

        private void complete() {
            if (finished == null) {
                throw new IllegalStateException("The model stopped without finishing its answer");
            }
            Instant completedAt = now();
            // Saved before the last event goes out, because clients then read the message over REST.
            transaction.executeWithoutResult(tx -> {
                save(MessageStatus.COMPLETE);
                generations.markCompleted(job.generationId(), finished, firstTokenAt, completedAt);
            });
            stream.publish(GenerationEvent.USAGE, new EventPayload.UsageReported(Usage.of(
                    finished.promptTokens(), finished.completionTokens(), job.request().estimatedPromptTokens(),
                    startedAt, firstTokenAt, completedAt)));
            stream.end(GenerationEvent.COMPLETED, new EventPayload.Completed(job.generationId(), finished.reason()));
            log.info("Generation {} completed with {} in {} ms, {} tokens", job.generationId(),
                    job.request().model().id(), Duration.between(startedAt, completedAt).toMillis(), finished.completionTokens());
        }

        private void fail(ErrorCode code, String message) {
            try {
                transaction.executeWithoutResult(tx -> {
                    save(MessageStatus.FAILED);
                    generations.markFailed(job.generationId(), code, message, firstTokenAt, now());
                });
            } catch (Exception e) {
                // Still tell whoever is watching. The next start marks the row as interrupted.
                log.error("Could not save the failure of generation {}", job.generationId(), e);
            }
            stream.end(GenerationEvent.FAILED, new EventPayload.Failed(job.generationId(), code, message, true));
        }

        private void save(MessageStatus status) {
            conversations.updateAnswer(job.answerId(), answer.content(), status);
        }
    }

    /** With the precision Postgres keeps, so that the live numbers equal the stored ones. */
    private static Instant now() {
        return Instant.now().truncatedTo(ChronoUnit.MICROS);
    }
}
