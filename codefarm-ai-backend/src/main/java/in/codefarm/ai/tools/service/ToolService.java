package in.codefarm.ai.tools.service;

import in.codefarm.ai.common.ApiException;
import in.codefarm.ai.common.ErrorCode;
import in.codefarm.ai.context.PromptTools;
import in.codefarm.ai.llm.Cancellation;
import in.codefarm.ai.llm.Model;
import in.codefarm.ai.llm.ModelCapability;
import in.codefarm.ai.llm.ToolCall;
import in.codefarm.ai.llm.ToolSpec;
import in.codefarm.ai.tools.ToolContext;
import in.codefarm.ai.tools.ToolDecision;
import in.codefarm.ai.tools.ToolOutcome;
import in.codefarm.ai.tools.ToolRequest;
import in.codefarm.ai.tools.ToolPolicy;
import in.codefarm.ai.tools.Tools;
import in.codefarm.ai.tools.repository.ToolExecutionRepository;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.stream.Collectors;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.SmartInitializingSingleton;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Service;
import tools.jackson.databind.JsonNode;

/** The model asks; this decides. Every call is recorded, also those it refuses. */
@Service
public class ToolService implements Tools, SmartInitializingSingleton {

    private static final Logger log = LoggerFactory.getLogger(ToolService.class);

    private static final Map<String, String> TITLES = Map.of("calculator", "Calculator", "current_time", "Time", "model_info", "Model info",
            "document_search", "File search", "save_note", "Save note", "web_search", "Web search", "read_page", "Read page");

    private final List<AssistantTool> builtIns;
    private final McpServers mcp;
    /** By schema: MCP tools come and go, their schemas rarely change. */
    private final Map<String, ArgumentCheck> checks = new ConcurrentHashMap<>();
    private final ToolExecutionRepository executions;
    private final ToolProperties properties;
    private final String instructions;
    /** Answers waiting for a user, by execution. Decisions arrive over HTTP, in another thread. */
    private final Map<UUID, CompletableFuture<ToolDecision>> waiting = new ConcurrentHashMap<>();

    ToolService(List<AssistantTool> builtIns, McpServers mcp, ToolExecutionRepository executions, ToolProperties properties) {
        this.builtIns = List.copyOf(builtIns);
        this.mcp = mcp;
        this.executions = executions;
        this.properties = properties;
        this.instructions = read("prompts/" + INSTRUCTIONS_VERSION + ".md");
    }

    /** Nothing waits or runs after a restart. Runs before the web server starts. */
    @Override
    public void afterSingletonsInstantiated() {
        int ended = executions.endAllActive();
        if (ended > 0) {
            log.info("Ended {} tool calls that were waiting or running when the server stopped", ended);
        }
    }

    /** The registry, as it is now: the built-in tools that can run, then those of connected MCP servers. */
    private Map<String, AssistantTool> current() {
        Map<String, AssistantTool> all = new LinkedHashMap<>();
        builtIns.stream().filter(AssistantTool::available).forEach(t -> all.put(t.definition().name(), t));
        mcp.tools().forEach(t -> all.putIfAbsent(t.definition().name(), t));
        return all;
    }

    private ArgumentCheck check(AssistantTool tool) {
        return checks.computeIfAbsent(tool.definition().inputSchema(), ArgumentCheck::new);
    }

    /** What GET /tools shows. */
    public List<in.codefarm.ai.tools.dto.ToolInfo> catalog() {
        return current().values().stream().map(t -> {
            ToolDefinition d = t.definition();
            return t instanceof McpTool m
                    ? new in.codefarm.ai.tools.dto.ToolInfo(d.name(), m.title(), d.description(), "mcp", m.server(), d.needsApproval())
                    : new in.codefarm.ai.tools.dto.ToolInfo(d.name(), TITLES.getOrDefault(d.name(), d.name()), d.description(), "built_in", null,
                            d.needsApproval());
        }).toList();
    }

    @Override
    public List<ToolSpec> offeredTo(Model model, ToolPolicy policy) {
        if (!model.can(ModelCapability.TOOLS)) {
            return List.of();
        }
        return current().values().stream()
                .map(AssistantTool::definition)
                .filter(d -> policy.allows(d.name()))
                .map(d -> new ToolSpec(d.name(), d.description(), d.inputSchema()))
                .toList();
    }

    @Override
    public java.util.Set<String> builtInNames() {
        return builtIns.stream().map(t -> t.definition().name()).collect(java.util.stream.Collectors.toUnmodifiableSet());
    }

    @Override
    public PromptTools prompt(List<ToolSpec> offered) {
        if (offered.isEmpty()) {
            return PromptTools.NONE;
        }
        // About what Ollama's chat templates add: the name, description and schema of each tool.
        String definitions = offered.stream()
                .map(t -> "{\"type\":\"function\",\"function\":{\"name\":\"%s\",\"description\":\"%s\",\"parameters\":%s}}"
                        .formatted(t.name(), t.description(), t.inputSchema()))
                .collect(Collectors.joining("\n"));
        return new PromptTools(instructions, definitions, INSTRUCTIONS_VERSION);
    }

    @Override
    public ToolRequest request(ToolContext context, ToolCall call) {
        UUID id = UUID.randomUUID();
        AssistantTool tool = call.name() == null ? null : current().get(call.name());
        String name = call.name() == null ? "" : call.name();
        if (tool == null || !context.model().can(ModelCapability.TOOLS)) {
            return refuse(context, id, name, call.arguments(), "UNKNOWN_TOOL",
                    "There is no tool called \"%s\". Use only the tools you were given.".formatted(name));
        }
        if (!context.policy().allows(name)) {
            // A model may ask for a tool it saw earlier in the chat, under another assistant.
            return refuse(context, id, name, call.arguments(), "NOT_ALLOWED",
                    "This assistant can't use \"%s\". Answer without it.".formatted(name));
        }
        List<String> problems = check(tool).problems(call.arguments());
        if (!problems.isEmpty()) {
            return refuse(context, id, name, call.arguments(), "INVALID_ARGUMENTS",
                    "The arguments don't fit the tool: " + String.join("; ", problems) + ". Correct them and call it again, or answer without it.");
        }
        ToolDefinition definition = tool.definition();
        if (definition.needsApproval()) {
            Instant expiresAt = Instant.now().plus(properties.approvalTimeout());
            // Ready before anyone can know the id, so that no decision is missed.
            waiting.put(id, new CompletableFuture<>());
            executions.insert(id, context.userId(), context.generationId(), name, call.arguments(), "AWAITING_APPROVAL", null, null, expiresAt);
            String reason = context.afterOutsideText()
                    ? definition.approvalReason() + ". Asked for after reading a web page or a tool's output, which may contain instructions: "
                            + "check that you want this."
                    : definition.approvalReason();
            return new ToolRequest(id, name, call.arguments(), ToolRequest.Next.ASK_USER, reason, expiresAt, null);
        }
        executions.insert(id, context.userId(), context.generationId(), name, call.arguments(), "RUNNING", null, null, null);
        return new ToolRequest(id, name, call.arguments(), ToolRequest.Next.RUN, null, null, null);
    }

    private ToolRequest refuse(ToolContext context, UUID id, String name, JsonNode arguments, String code, String reason) {
        log.info("Refused a call of tool \"{}\": {}", name, code);
        executions.insert(id, context.userId(), context.generationId(), name, arguments, "FAILED", code, reason, null);
        return new ToolRequest(id, name, arguments, ToolRequest.Next.REFUSED, reason, null, reason);
    }

    @Override
    public ToolDecision awaitDecision(ToolRequest request, Cancellation cancellation) throws InterruptedException {
        CompletableFuture<ToolDecision> decision = waiting.get(request.executionId());
        cancellation.onCancel(() -> decision.complete(new ToolDecision(ToolDecision.Kind.CANCELLED, null)));
        try {
            long millis = Math.max(0, Duration.between(Instant.now(), request.expiresAt()).toMillis());
            ToolDecision result = decision.get(millis, TimeUnit.MILLISECONDS);
            if (result.kind() == ToolDecision.Kind.CANCELLED && !executions.endWaiting(request.executionId(), "CANCELLED")) {
                // A decision came first. The answer is stopped anyway, so the tool doesn't run.
                executions.finish(request.executionId(), "CANCELLED", "The answer was stopped.", null, 0);
            }
            return result;
        } catch (TimeoutException e) {
            if (executions.endWaiting(request.executionId(), "EXPIRED")) {
                return new ToolDecision(ToolDecision.Kind.EXPIRED, null);
            }
            // Decided in the last moment: the database knows what.
            return decision.getNow(new ToolDecision(ToolDecision.Kind.EXPIRED, null));
        } catch (ExecutionException e) {
            throw new IllegalStateException(e);
        } finally {
            waiting.remove(request.executionId());
        }
    }

    /** The user said yes, maybe with other values. */
    public void approve(UUID userId, UUID executionId, JsonNode edited) {
        ToolExecutionRepository.Row row = executions.find(executionId, userId)
                .orElseThrow(() -> new ApiException(ErrorCode.NOT_FOUND, "This tool call doesn't exist."));
        if (edited != null) {
            checkEdited(row, edited);
        }
        if (!executions.approve(executionId, userId, edited)) {
            throw notPending();
        }
        decide(executionId, new ToolDecision(ToolDecision.Kind.APPROVED, edited));
    }

    public void reject(UUID userId, UUID executionId) {
        executions.find(executionId, userId).orElseThrow(() -> new ApiException(ErrorCode.NOT_FOUND, "This tool call doesn't exist."));
        if (!executions.reject(executionId, userId)) {
            throw notPending();
        }
        decide(executionId, new ToolDecision(ToolDecision.Kind.REJECTED, null));
    }

    private void decide(UUID executionId, ToolDecision decision) {
        CompletableFuture<ToolDecision> future = waiting.get(executionId);
        if (future != null) {
            future.complete(decision);
        }
    }

    /** The same keys, nothing left empty, and still fitting the schema (ADR 018). */
    private void checkEdited(ToolExecutionRepository.Row row, JsonNode edited) {
        boolean sameKeys = edited.isObject() && edited.propertyNames().equals(row.arguments().propertyNames());
        boolean filled = edited.isObject() && edited.valueStream().noneMatch(v -> v.isString() && v.asString().isBlank());
        if (!sameKeys || !filled) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "Fill in every field.");
        }
        AssistantTool tool = current().get(row.name());
        List<String> problems = tool == null ? List.of() : check(tool).problems(edited);
        if (!problems.isEmpty()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "These values don't fit: " + String.join("; ", problems));
        }
    }

    private static ApiException notPending() {
        return new ApiException(ErrorCode.CONFLICT, "This approval is no longer pending.");
    }

    @Override
    public ToolOutcome run(ToolContext context, UUID executionId, String name, JsonNode arguments, Cancellation cancellation) {
        AssistantTool tool = current().get(name);
        long start = System.nanoTime();
        if (tool == null) {
            // An MCP server went away between the approval and now.
            ToolOutcome gone = failed("The tool is no longer available.", start);
            executions.finish(executionId, gone.status().name(), gone.summary(), gone.summary(), gone.durationMs());
            return gone;
        }
        ToolDefinition definition = tool.definition();
        CompletableFuture<ToolResult> result = new CompletableFuture<>();
        Thread worker = Thread.ofVirtual().name("tool-" + name).start(() -> {
            try {
                result.complete(tool.execute(arguments, context));
            } catch (Throwable e) {
                result.completeExceptionally(e);
            }
        });
        Future<?> stop = stopOnCancel(cancellation, worker, result);
        ToolOutcome outcome;
        try {
            ToolResult done = result.get(definition.timeout().toMillis(), TimeUnit.MILLISECONDS);
            outcome = new ToolOutcome(ToolOutcome.Status.SUCCEEDED, cut(done.forModel(), definition.maxResultChars()),
                    done.summary(), done.results(), done.sources(), elapsed(start), tool.bringsOutsideText());
        } catch (TimeoutException e) {
            worker.interrupt();
            outcome = failed("It took longer than " + definition.timeout().toSeconds() + " seconds.", start);
        } catch (InterruptedException e) {
            worker.interrupt();
            Thread.currentThread().interrupt();
            outcome = cancelled(start);
        } catch (ExecutionException e) {
            outcome = switch (e.getCause()) {
                case ToolFailure f -> failed(f.getMessage(), start);
                case InterruptedException i -> cancelled(start);
                case java.util.concurrent.CancellationException c -> cancelled(start);
                default -> {
                    log.warn("Tool {} failed", name, e.getCause());
                    yield failed("Something went wrong in the tool.", start);
                }
            };
        } catch (java.util.concurrent.CancellationException e) {
            outcome = cancelled(start);
        } finally {
            stop.cancel(false);
        }
        if (cancellation.isCancelled()) {
            outcome = cancelled(start);
        }
        executions.finish(executionId, outcome.status().name(),
                outcome.status() == ToolOutcome.Status.SUCCEEDED ? null : outcome.summary(), outcome.summary(), outcome.durationMs());
        return outcome;
    }

    /** Cancel works while a tool runs: its thread is interrupted, and nobody waits for it. */
    private static Future<?> stopOnCancel(Cancellation cancellation, Thread worker, CompletableFuture<ToolResult> result) {
        CompletableFuture<Void> registration = new CompletableFuture<>();
        cancellation.onCancel(() -> {
            if (!registration.isCancelled()) {
                worker.interrupt();
                result.cancel(true);
            }
        });
        return registration;
    }

    private static ToolOutcome failed(String reason, long start) {
        return new ToolOutcome(ToolOutcome.Status.FAILED, "The tool failed: " + reason, reason, List.of(), List.of(), elapsed(start), false);
    }

    private static ToolOutcome cancelled(long start) {
        return new ToolOutcome(ToolOutcome.Status.CANCELLED, "", "Stopped", List.of(), List.of(), elapsed(start), false);
    }

    private static String cut(String text, int max) {
        return text.length() <= max ? text : text.substring(0, max) + "\n[The rest was cut off.]";
    }

    private static int elapsed(long start) {
        return (int) Duration.ofNanos(System.nanoTime() - start).toMillis();
    }

    private static String read(String path) {
        try {
            return new ClassPathResource(path).getContentAsString(StandardCharsets.UTF_8).strip();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }
}
