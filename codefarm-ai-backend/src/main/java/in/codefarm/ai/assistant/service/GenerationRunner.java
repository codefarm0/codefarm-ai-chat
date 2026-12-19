package in.codefarm.ai.assistant.service;

import in.codefarm.ai.assistant.GenerationStatus;
import in.codefarm.ai.assistant.Truncation;
import in.codefarm.ai.assistant.dto.EventPayload;
import in.codefarm.ai.assistant.dto.GenerationEvent;
import in.codefarm.ai.assistant.dto.Usage;
import in.codefarm.ai.assistant.repository.GenerationRepository;
import in.codefarm.ai.common.ApiException;
import in.codefarm.ai.common.ErrorCode;
import in.codefarm.ai.context.AssembledContext;
import in.codefarm.ai.context.ContextBuilder;
import in.codefarm.ai.conversation.ContentPart;
import in.codefarm.ai.conversation.ConversationDeleted;
import in.codefarm.ai.conversation.Conversations;
import in.codefarm.ai.conversation.MessageStatus;
import in.codefarm.ai.jobs.JobQueue;
import in.codefarm.ai.llm.Cancellation;
import in.codefarm.ai.llm.InferenceScheduler;
import in.codefarm.ai.llm.LLMEvent;
import in.codefarm.ai.llm.LLMGateway;
import in.codefarm.ai.llm.LLMRequest;
import in.codefarm.ai.llm.Model;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.context.event.ContextClosedEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionalEventListener;
import org.springframework.transaction.support.TransactionOperations;

/** Writes answers, each in its own virtual thread. It doesn't matter whether anybody is connected. */
@Component
class GenerationRunner {

    static final String RESTARTED = "This answer stopped when the server restarted.";

    private static final Logger log = LoggerFactory.getLogger(GenerationRunner.class);

    /** How much of an answer a crash can lose. */
    private static final Duration SAVE_INTERVAL = Duration.ofSeconds(1);
    private static final Duration SHUTDOWN_WAIT = Duration.ofSeconds(5);

    record Job(UUID generationId, UUID userId, UUID conversationId, UUID questionId, UUID answerId, Model model) {}

    private final LLMGateway gateway;
    private final ContextBuilder contexts;
    private final GenerationStreams streams;
    private final GenerationRepository generations;
    private final Conversations conversations;
    private final JobQueue jobs;
    private final TransactionOperations transaction;
    private final Map<UUID, Run> active = new ConcurrentHashMap<>();

    GenerationRunner(
            LLMGateway gateway,
            ContextBuilder contexts,
            GenerationStreams streams,
            GenerationRepository generations,
            Conversations conversations,
            JobQueue jobs,
            TransactionOperations transaction) {
        this.gateway = gateway;
        this.contexts = contexts;
        this.streams = streams;
        this.generations = generations;
        this.conversations = conversations;
        this.jobs = jobs;
        this.transaction = transaction;
    }

    /**
     * Call only after the generation is committed: from here on, other threads look for it.
     *
     * @param ticket the place in the line for the model. The runner closes it.
     */
    void start(Job job, InferenceScheduler.Ticket ticket) {
        GenerationStream stream = streams.open(job.generationId());
        Run run = new Run(job, stream, ticket);
        active.put(job.generationId(), run);
        stream.publish(GenerationEvent.QUEUED, new EventPayload.Queued(job.generationId(), Math.max(0, ticket.ahead())));
        // Log lines of the answer keep the id of the request that asked for it.
        Map<String, String> logContext = MDC.getCopyOfContextMap();
        run.thread = Thread.ofVirtual().name("generation-" + job.generationId()).start(() -> {
            if (logContext != null) {
                MDC.setContextMap(logContext);
            }
            run.execute();
        });
    }

    /** Asks an answer to stop, and returns at once. False if it isn't being written. */
    boolean cancel(UUID generationId) {
        Run run = active.get(generationId);
        if (run == null) {
            return false;
        }
        run.cancellation.cancel();
        return true;
    }

    /** Nobody can read the answer any more, so the model shouldn't go on writing it. */
    @TransactionalEventListener
    void stopAnswerOf(ConversationDeleted event) {
        if (event.activeGenerationId() != null) {
            cancel(event.activeGenerationId());
        }
    }

    /** Ends every answer and saves its text, so that nobody waits for a server that is going away. */
    @EventListener(ContextClosedEvent.class)
    void stopAll() throws InterruptedException {
        List<Run> runs = List.copyOf(active.values());
        runs.forEach(run -> {
            run.shuttingDown = true;
            run.cancellation.cancel();
        });
        Instant deadline = Instant.now().plus(SHUTDOWN_WAIT);
        for (Run run : runs) {
            if (run.thread != null) {
                run.thread.join(Duration.between(Instant.now(), deadline));
            }
        }
    }

    /** The state of one answer while it is written. Used by one thread, except for the volatile fields. */
    private class Run {

        private final Job job;
        private final GenerationStream stream;
        private final InferenceScheduler.Ticket ticket;
        private final Cancellation cancellation = new Cancellation();
        private volatile boolean shuttingDown;
        private volatile Thread thread;

        private final AnswerBuilder answer = new AnswerBuilder();
        private AssembledContext context;
        private Citations citations = new Citations(List.of());
        private Instant startedAt;
        private Instant firstTokenAt;
        private Instant savedAt;
        private LLMEvent.Finished finished;

        Run(Job job, GenerationStream stream, InferenceScheduler.Ticket ticket) {
            this.job = job;
            this.stream = stream;
            this.ticket = ticket;
        }

        void execute() {
            try (ticket) {
                if (ticket.awaitTurn(cancellation, this::moved) && assemble() && begin()) {
                    gateway.stream(new LLMRequest(job.model(), context.messages()), cancellation, this::onEvent);
                }
                if (finished != null) {
                    complete();
                } else if (shuttingDown) {
                    end(GenerationStatus.INTERRUPTED, ErrorCode.INTERRUPTED, RESTARTED);
                } else if (cancellation.isCancelled()) {
                    end(GenerationStatus.CANCELLED, null, null);
                } else {
                    end(GenerationStatus.FAILED, ErrorCode.INTERNAL, "The model stopped in the middle of its answer.");
                }
            } catch (ApiException e) {
                log.warn("Generation {} failed: {}", job.generationId(), e.getMessage(), e.getCause());
                end(GenerationStatus.FAILED, e.code(), e.getMessage());
            } catch (Exception e) {
                log.error("Generation {} failed", job.generationId(), e);
                end(GenerationStatus.FAILED, ErrorCode.INTERNAL, "Something went wrong while answering.");
            } finally {
                active.remove(job.generationId());
            }
        }

        private void moved(int ahead) {
            stream.publish(GenerationEvent.QUEUED, new EventPayload.Queued(job.generationId(), ahead));
        }

        /** Only now, because it may need the model. Returns false if it was cancelled or the chat is gone. */
        private boolean assemble() {
            context = contexts.build(job.userId(), job.conversationId(), job.questionId(), job.model(), cancellation).orElse(null);
            if (context == null) {
                cancellation.cancel();
                return false;
            }
            citations = new Citations(context.sources());
            return true;
        }

        /** Returns false if the chat was deleted before this answer could be found and stopped. */
        private boolean begin() {
            startedAt = now();
            savedAt = startedAt;
            boolean exists = transaction.execute(tx -> {
                save(MessageStatus.STREAMING);
                return generations.markStarted(job.generationId(), startedAt, context);
            });
            if (!exists) {
                cancellation.cancel();
                return false;
            }
            stream.publish(GenerationEvent.STARTED, new EventPayload.Started(
                    job.generationId(), job.model().id(), job.model().contextWindow(), context.manifest().estimatedPromptTokens()));
            return true;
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
                    // As soon as a marker is complete, so that its chip appears while the answer is written.
                    for (ContentPart.Citation c : citations.newIn(answer.text())) {
                        answer.addCitation(c);
                        stream.publish(GenerationEvent.CITATION, new EventPayload.Citation(
                                c.marker(), c.sourceType(), c.sourceId(), c.title(), c.locator(), c.url(), c.snippet()));
                    }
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
            Instant completedAt = now();
            int estimate = context.manifest().estimatedPromptTokens();
            Truncation truncation = Truncation.of(finished.promptTokens(), context.manifest());
            // Saved before the last event goes out, because clients then read the message over REST.
            transaction.executeWithoutResult(tx -> {
                save(MessageStatus.COMPLETE);
                generations.markCompleted(job.generationId(), finished, truncation, firstTokenAt, completedAt);
                if (conversations.findUntitled(job.conversationId()).isPresent()) {
                    TitleJob.enqueue(jobs, job.conversationId());
                }
                contexts.answered(job.conversationId(), job.answerId(), job.model(), context,
                        truncation == Truncation.SUSPECTED ? null : finished.promptTokens());
            });
            Usage usage = Usage.of(
                    finished.promptTokens(), finished.completionTokens(), estimate, startedAt, firstTokenAt, completedAt);
            stream.publish(GenerationEvent.USAGE, new EventPayload.UsageReported(usage));
            stream.end(GenerationEvent.COMPLETED, new EventPayload.Completed(job.generationId(), finished.reason()));
            log.info("Generation {} completed with {}: {}", job.generationId(), job.model().id(), usage);
            if (truncation == Truncation.SUSPECTED) {
                log.warn("Generation {}: the prompt was probably cut, {} tokens estimated but {} counted",
                        job.generationId(), estimate, finished.promptTokens());
            }
        }

        /** Keeps whatever was written so far. */
        private void end(GenerationStatus status, ErrorCode code, String detail) {
            try {
                transaction.executeWithoutResult(tx -> {
                    save(MessageStatus.valueOf(status.name()));
                    generations.markEnded(job.generationId(), status, code, detail, firstTokenAt, now());
                });
            } catch (Exception e) {
                // Still tell whoever is watching. The next start marks the row as interrupted.
                log.error("Could not save the end of generation {}", job.generationId(), e);
            }
            if (status == GenerationStatus.CANCELLED) {
                stream.end(GenerationEvent.CANCELLED, new EventPayload.Cancelled(job.generationId()));
            } else {
                stream.end(GenerationEvent.FAILED, new EventPayload.Failed(job.generationId(), code, detail, true));
            }
        }

        /** While it is written, as it streams. At the end, without markers that cite nothing. */
        private void save(MessageStatus status) {
            boolean last = status != MessageStatus.STREAMING;
            conversations.updateAnswer(job.answerId(), last ? answer.content(citations::clean) : answer.content(), status);
        }
    }

    /** With the precision Postgres keeps, so that the live numbers equal the stored ones. */
    private static Instant now() {
        return Instant.now().truncatedTo(ChronoUnit.MICROS);
    }
}
