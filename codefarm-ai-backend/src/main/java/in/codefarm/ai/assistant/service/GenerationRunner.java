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
import in.codefarm.ai.context.AssistantPrompt;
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
import in.codefarm.ai.llm.LLMMessage;
import in.codefarm.ai.llm.Model;
import in.codefarm.ai.llm.ToolCall;
import in.codefarm.ai.llm.ToolSpec;
import in.codefarm.ai.llm.FinishReason;
import in.codefarm.ai.assistants.Assistants;
import in.codefarm.ai.memory.Memories;
import in.codefarm.ai.tools.ToolPolicy;
import in.codefarm.ai.memory.MemoryRequest;
import tools.jackson.databind.node.JsonNodeFactory;
import in.codefarm.ai.tools.ToolContext;
import in.codefarm.ai.tools.ToolDecision;
import in.codefarm.ai.tools.ToolOutcome;
import in.codefarm.ai.tools.ToolRequest;
import in.codefarm.ai.tools.Tools;
import java.util.ArrayList;
import tools.jackson.databind.JsonNode;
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
    /** Rounds in which the model may ask for tools. After them, it has to answer. */
    static final int MAX_TOOL_ROUNDS = 4;
    /** Calls per round. A small model sometimes asks for the same tool many times at once. */
    static final int MAX_CALLS_PER_ROUND = 3;

    /** @param assistantId who answers, or null for the general assistant */
    record Job(UUID generationId, UUID userId, UUID conversationId, UUID questionId, UUID answerId, Model model, UUID assistantId) {}

    private final LLMGateway gateway;
    private final ContextBuilder contexts;
    private final GenerationStreams streams;
    private final GenerationRepository generations;
    private final Conversations conversations;
    private final JobQueue jobs;
    private final TransactionOperations transaction;
    private final Tools tools;
    private final InferenceScheduler scheduler;
    private final Memories memories;
    private final Assistants assistants;
    private final Map<UUID, Run> active = new ConcurrentHashMap<>();

    GenerationRunner(
            LLMGateway gateway,
            ContextBuilder contexts,
            GenerationStreams streams,
            GenerationRepository generations,
            Conversations conversations,
            JobQueue jobs,
            TransactionOperations transaction,
            Tools tools,
            InferenceScheduler scheduler,
            Memories memories,
            Assistants assistants) {
        this.gateway = gateway;
        this.contexts = contexts;
        this.streams = streams;
        this.generations = generations;
        this.conversations = conversations;
        this.jobs = jobs;
        this.transaction = transaction;
        this.tools = tools;
        this.scheduler = scheduler;
        this.memories = memories;
        this.assistants = assistants;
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
        /** Given back while a tool waits for the user, and taken again after. */
        private InferenceScheduler.Ticket ticket;
        private final Cancellation cancellation = new Cancellation();
        private volatile boolean shuttingDown;
        private volatile Thread thread;

        private final AnswerBuilder answer = new AnswerBuilder();
        private AssembledContext context;
        private Citations citations = new Citations(List.of());
        /** Whether a tool brought text from outside into this answer: later approvals say so. */
        private boolean outsideText;
        private Instant startedAt;
        private Instant firstTokenAt;
        private Instant savedAt;
        private LLMEvent.Finished finished;
        private List<ToolSpec> offered = List.of();
        private UUID projectId;
        /** Of this round: what the model wrote and asked for. */
        private final StringBuilder roundText = new StringBuilder();
        private List<ToolCall> requested = List.of();
        /** The first round's counts are those the estimate is compared with. */
        private LLMEvent.Finished first;
        private int completionTokens;
        private boolean limitReached;
        /** What the user wrote. */
        private String question = "";
        /** What the user asked to remember, or null. Saved without the model. */
        private String remembering;
        /** Null for the general assistant, which may use every tool. */
        private Assistants.Profile assistant;
        private ToolPolicy policy = ToolPolicy.ALL;

        Run(Job job, GenerationStream stream, InferenceScheduler.Ticket ticket) {
            this.job = job;
            this.stream = stream;
            this.ticket = ticket;
        }

        void execute() {
            try {
                if (ticket.awaitTurn(cancellation, this::moved) && assemble() && begin()) {
                    if (remembering != null) {
                        remember();
                    } else {
                        converse();
                    }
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
                ticket.close();
                active.remove(job.generationId());
            }
        }

        /**
         * The tool loop. The model may ask for tools; each call is checked, maybe approved, run, and
         * its result goes back to the model, until it answers or the rounds are used up. The model
         * only asks. What runs is decided by {@link Tools}.
         */
        private void converse() throws InterruptedException {
            List<LLMMessage> messages = new ArrayList<>(context.messages());
            for (int round = 0; ; round++) {
                boolean last = round == MAX_TOOL_ROUNDS;
                LLMRequest request = new LLMRequest(job.model(), List.copyOf(messages));
                roundText.setLength(0);
                requested = List.of();
                finished = null;
                gateway.stream(last || offered.isEmpty() ? request : request.withTools(offered), cancellation, this::onEvent);
                if (finished == null || cancellation.isCancelled()) {
                    finished = null;
                    return;
                }
                first = first == null ? finished : first;
                completionTokens += finished.completionTokens();
                if (requested.isEmpty() || last) {
                    limitReached = last;
                    return;
                }
                messages.add(LLMMessage.askedFor(roundText.toString(), requested));
                int n = 0;
                for (ToolCall call : requested) {
                    String result = n++ < MAX_CALLS_PER_ROUND
                            ? handle(call)
                            : "Not run: at most %d tools at once. Ask again if you still need it.".formatted(MAX_CALLS_PER_ROUND);
                    if (cancellation.isCancelled()) {
                        finished = null;
                        return;
                    }
                    messages.add(LLMMessage.toolResult(call, result));
                }
            }
        }

        /**
         * "Remember that..." is done by the server, so that it works with every model and only the
         * user's own words can save a memory. The user sees it as a tool card, then a fixed reply.
         */
        private void remember() {
            Memories.Saved saved = memories.remember(job.userId(), job.conversationId(), job.questionId(), remembering);
            if (saved == Memories.Saved.SAVED) {
                UUID executionId = UUID.randomUUID();
                JsonNode arguments = JsonNodeFactory.instance.objectNode().put("content", remembering);
                answer.addToolCall(new ContentPart.ToolCall(executionId, Memories.SAVE_MEMORY, arguments, "requested", null, null, null));
                stream.publish(GenerationEvent.TOOL_REQUESTED, new EventPayload.ToolCallRequested(executionId, Memories.SAVE_MEMORY, arguments));
                answer.updateToolCall(executionId, p -> p.with("running", arguments, null, null, null));
                stream.publish(GenerationEvent.TOOL_STARTED, new EventPayload.ToolCallStarted(executionId, Memories.SAVE_MEMORY, null));
                toolEnded(executionId, Memories.SAVE_MEMORY, "succeeded", "Saved to memory", List.of(), 0);
            }
            onEvent(new LLMEvent.ContentDelta(Memories.reply(saved)));
            finished = new LLMEvent.Finished(FinishReason.STOP, 0, 0);
            first = finished;
        }

        /** Returns what the model is told. */
        private String handle(ToolCall call) throws InterruptedException {
            ToolContext tool = new ToolContext(
                    job.userId(), job.conversationId(), projectId, job.generationId(), job.model(), citations.nextMarker(), outsideText,
                    policy);
            ToolRequest r = tools.request(tool, call);
            answer.addToolCall(new ContentPart.ToolCall(r.executionId(), r.name(), r.arguments(), "requested", null, null, null));
            stream.publish(GenerationEvent.TOOL_REQUESTED, new EventPayload.ToolCallRequested(r.executionId(), r.name(), r.arguments()));
            return switch (r.next()) {
                case REFUSED -> {
                    toolEnded(r.executionId(), r.name(), "failed", r.reason(), List.of(), 0);
                    yield r.messageForModel();
                }
                case RUN -> runTool(tool, r, r.arguments(), null);
                case ASK_USER -> askUser(tool, r);
            };
        }

        /** The model isn't needed while the user decides, so the next answer in line may use it. */
        private String askUser(ToolContext tool, ToolRequest r) throws InterruptedException {
            answer.updateToolCall(r.executionId(), p -> p.with("awaiting_approval", p.arguments(), null, null, null));
            stream.publish(GenerationEvent.TOOL_APPROVAL_REQUIRED,
                    new EventPayload.ToolApprovalRequired(r.executionId(), r.name(), r.arguments(), r.reason(), r.expiresAt()));
            transaction.executeWithoutResult(tx -> {
                save(MessageStatus.STREAMING);
                generations.markWaiting(job.generationId(), true);
            });
            ticket.close();
            ToolDecision decision = tools.awaitDecision(r, cancellation);
            if (decision.kind() == ToolDecision.Kind.CANCELLED) {
                answer.updateToolCall(r.executionId(), p -> p.with("failed", p.arguments(), "Stopped", null, null));
                return "";
            }
            String result = decision.kind() == ToolDecision.Kind.APPROVED
                    ? runTool(tool, r, decision.editedArguments() != null ? decision.editedArguments() : r.arguments(), decision.editedArguments())
                    : declined(r, decision);
            ticket = scheduler.rejoin();
            if (!ticket.awaitTurn(cancellation, this::moved)) {
                return "";
            }
            generations.markWaiting(job.generationId(), false);
            return result;
        }

        private String declined(ToolRequest r, ToolDecision decision) {
            toolEnded(r.executionId(), r.name(), decision.kind() == ToolDecision.Kind.REJECTED ? "rejected" : "expired", null, List.of(), 0);
            return decision.messageForModel();
        }

        private String runTool(ToolContext tool, ToolRequest r, JsonNode arguments, JsonNode edited) {
            answer.updateToolCall(r.executionId(), p -> p.with("running", arguments, null, null, null));
            stream.publish(GenerationEvent.TOOL_STARTED, new EventPayload.ToolCallStarted(r.executionId(), r.name(), edited));
            ToolOutcome outcome = tools.run(tool, r.executionId(), r.name(), arguments, cancellation);
            outsideText |= outcome.outsideText();
            citations.add(outcome.sources());
            List<ContentPart.ToolResult> results = outcome.results().stream()
                    .map(i -> new ContentPart.ToolResult(i.title(), i.url(), i.documentId(), i.locator()))
                    .toList();
            toolEnded(r.executionId(), r.name(), outcome.status() == ToolOutcome.Status.SUCCEEDED ? "succeeded" : "failed",
                    outcome.summary(), results, outcome.durationMs());
            return outcome.messageForModel();
        }

        private void toolEnded(UUID executionId, String name, String status, String summary, List<ContentPart.ToolResult> results, int durationMs) {
            List<ContentPart.ToolResult> shown = results.isEmpty() ? null : results;
            answer.updateToolCall(executionId, p -> p.with(status, p.arguments(), summary, shown, durationMs));
            stream.publish(GenerationEvent.TOOL_COMPLETED,
                    new EventPayload.ToolCallCompleted(executionId, name, status, durationMs, summary, shown));
            save(MessageStatus.STREAMING);
        }

        private void moved(int ahead) {
            stream.publish(GenerationEvent.QUEUED, new EventPayload.Queued(job.generationId(), ahead));
        }

        /** Only now, because it may need the model. Returns false if it was cancelled or the chat is gone. */
        private boolean assemble() {
            List<Conversations.HistoryMessage> branch = conversations.history(job.questionId());
            question = branch.isEmpty() ? "" : branch.getLast().text();
            remembering = MemoryRequest.parse(question).orElse(null);
            // Deleted since the question was sent: the general assistant answers.
            assistant = job.assistantId() == null ? null : assistants.find(job.userId(), job.assistantId()).orElse(null);
            policy = assistant == null ? ToolPolicy.ALL : ToolPolicy.only(assistant.allowedTools());
            offered = remembering != null ? List.of() : tools.offeredTo(job.model(), policy);
            AssistantPrompt who = assistant == null ? null
                    : new AssistantPrompt(assistant.name(), assistant.instructions(), assistant.promptVersion(), assistant.builtIn());
            context = contexts.build(job.userId(), job.conversationId(), job.questionId(), job.model(), tools.prompt(offered), who,
                            cancellation)
                    .orElse(null);
            if (context == null) {
                cancellation.cancel();
                return false;
            }
            citations = new Citations(context.sources());
            projectId = conversations.projectOf(job.conversationId()).orElse(null);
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
                case LLMEvent.ToolCallsRequested(List<ToolCall> calls) -> {
                    requested = calls;
                    return;
                }
                case LLMEvent.ContentDelta(String text) -> {
                    roundText.append(text);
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
            finished = new LLMEvent.Finished(
                    limitReached ? FinishReason.TOOL_LIMIT : finished.reason(), first.promptTokens(), completionTokens);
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
                // Without the model there is no count to learn from.
                contexts.answered(job.conversationId(), job.answerId(), job.model(), context,
                        truncation == Truncation.SUSPECTED || remembering != null ? null : finished.promptTokens());
                if (remembering == null) {
                    memories.answered(job.userId(), job.conversationId(), job.questionId(), job.answerId(), question);
                }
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
