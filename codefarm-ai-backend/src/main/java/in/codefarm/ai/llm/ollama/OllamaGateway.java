package in.codefarm.ai.llm.ollama;

import in.codefarm.ai.common.ApiException;
import in.codefarm.ai.common.ErrorCode;
import in.codefarm.ai.llm.Cancellation;
import in.codefarm.ai.llm.FinishReason;
import in.codefarm.ai.llm.LLMEvent;
import in.codefarm.ai.llm.LLMEvent.ContentDelta;
import in.codefarm.ai.llm.LLMEvent.Finished;
import in.codefarm.ai.llm.LLMEvent.ThinkingDelta;
import in.codefarm.ai.llm.LLMEvent.ToolCallsRequested;
import in.codefarm.ai.llm.LLMGateway;
import in.codefarm.ai.llm.LLMMessage;
import in.codefarm.ai.llm.LLMRequest;
import in.codefarm.ai.llm.Model;
import in.codefarm.ai.llm.ModelCapability;
import in.codefarm.ai.llm.ToolCall;
import in.codefarm.ai.llm.ToolSpec;
import java.util.UUID;
import org.springframework.ai.chat.messages.ToolResponseMessage;
import org.springframework.ai.tool.ToolCallback;
import org.springframework.ai.tool.definition.ToolDefinition;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import io.netty.resolver.DefaultAddressResolverGroup;
import java.io.IOException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;
import java.util.concurrent.TimeoutException;
import java.util.function.Consumer;
import java.util.stream.Stream;
import org.springframework.ai.chat.messages.AssistantMessage;
import org.springframework.ai.chat.messages.Message;
import org.springframework.ai.chat.messages.SystemMessage;
import org.springframework.ai.chat.messages.UserMessage;
import org.springframework.ai.chat.metadata.Usage;
import org.springframework.ai.chat.model.ChatModel;
import org.springframework.ai.chat.model.ChatResponse;
import org.springframework.ai.chat.model.Generation;
import org.springframework.ai.chat.prompt.Prompt;
import org.springframework.ai.ollama.OllamaChatModel;
import org.springframework.ai.ollama.api.OllamaApi;
import org.springframework.ai.ollama.api.OllamaChatOptions;
import org.springframework.http.client.reactive.ReactorClientHttpConnector;
import org.springframework.stereotype.Component;
import org.springframework.web.reactive.function.client.WebClient;
import org.springframework.web.reactive.function.client.WebClientException;
import org.springframework.web.reactive.function.client.WebClientResponseException;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import reactor.netty.http.client.HttpClient;

/** Talks to Ollama through Spring AI. No Spring AI or Reactor type leaves this class. */
@Component
class OllamaGateway implements LLMGateway {

    /** Long enough to join the tokens of a fast model, too short to notice. */
    private static final Duration BATCH_TIME = Duration.ofMillis(40);
    private static final int BATCH_SIZE = 64;
    private static final JsonMapper JSON = new JsonMapper();

    private final ChatModel chat;
    private final Duration silenceTimeout;

    OllamaGateway(OllamaProperties properties) {
        // Reactor Netty, because it closes the connection when an answer is cancelled. Java's own client
        // keeps it open, and the model keeps writing. The JVM's name lookup is enough for one address.
        HttpClient http = HttpClient.create().resolver(DefaultAddressResolverGroup.INSTANCE);
        this.chat = OllamaChatModel.builder()
                .ollamaApi(OllamaApi.builder()
                        .baseUrl(properties.baseUrl().toString())
                        .webClientBuilder(WebClient.builder().clientConnector(new ReactorClientHttpConnector(http)))
                        .build())
                .build();
        this.silenceTimeout = properties.silenceTimeout();
    }

    @Override
    public void stream(LLMRequest request, Cancellation cancellation, Consumer<LLMEvent> onEvent) {
        // Cancelling closes the connection, and Ollama then stops working on the answer.
        Mono<Void> cancelled = Mono.create(sink -> cancellation.onCancel(sink::success));
        Flux<List<LLMEvent>> events = chat.stream(toPrompt(request))
                .timeout(silenceTimeout)
                .concatMapIterable(OllamaGateway::toEvents)
                .takeUntilOther(cancelled)
                .bufferTimeout(BATCH_SIZE, BATCH_TIME, true);

        try (Stream<List<LLMEvent>> batches = events.toStream()) {
            Iterator<List<LLMEvent>> iterator = batches.iterator();
            while (true) {
                List<LLMEvent> batch;
                // Only Ollama's failures are translated, not those of the consumer.
                try {
                    if (!iterator.hasNext()) {
                        return;
                    }
                    batch = iterator.next();
                } catch (RuntimeException e) {
                    throw translate(e, request.model());
                }
                joinDeltas(batch).forEach(onEvent);
            }
        }
    }

    private static Prompt toPrompt(LLMRequest request) {
        Model model = request.model();
        var options = OllamaChatOptions.builder()
                .model(model.runtimeModel())
                .numCtx(model.contextWindow())
                .numPredict(request.maxOutputTokens())
                .keepAlive(model.keepAlive());
        if (model.can(ModelCapability.THINKING)) {
            // Said either way, because Ollama lets such a model think unless told not to.
            if (request.thinking()) {
                options.enableThinking();
            } else {
                options.disableThinking();
            }
        }
        if (!request.tools().isEmpty()) {
            options.toolCallbacks(request.tools().stream().map(OllamaGateway::definitionOnly).toList());
        }
        return new Prompt(request.messages().stream().map(OllamaGateway::toSpringMessage).toList(), options.build());
    }

    /** Spring AI 2 only passes tools on to the model. Running them is the orchestrator's job, never this one's. */
    private static ToolCallback definitionOnly(ToolSpec spec) {
        ToolDefinition definition = ToolDefinition.builder()
                .name(spec.name())
                .description(spec.description())
                .inputSchema(spec.inputSchema())
                .build();
        return new ToolCallback() {
            @Override
            public ToolDefinition getToolDefinition() {
                return definition;
            }

            @Override
            public String call(String arguments) {
                throw new IllegalStateException("Tools are run by the orchestrator, not by Spring AI");
            }
        };
    }

    private static Message toSpringMessage(LLMMessage message) {
        return switch (message.role()) {
            case SYSTEM -> new SystemMessage(message.text());
            case USER -> new UserMessage(message.text());
            case ASSISTANT -> message.toolCalls().isEmpty()
                    ? new AssistantMessage(message.text())
                    : AssistantMessage.builder()
                            .content(message.text())
                            .toolCalls(message.toolCalls().stream()
                                    .map(c -> new AssistantMessage.ToolCall(c.id(), "function", c.name(), JSON.writeValueAsString(c.arguments())))
                                    .toList())
                            .build();
            case TOOL -> ToolResponseMessage.builder()
                    .responses(List.of(new ToolResponseMessage.ToolResponse(message.toolCallId(), message.toolName(), message.text())))
                    .build();
        };
    }

    private static List<LLMEvent> toEvents(ChatResponse chunk) {
        Generation result = chunk.getResult();
        if (result == null) {
            return List.of();
        }
        List<LLMEvent> events = new ArrayList<>();
        if (result.getMetadata().get("thinking") instanceof String thinking && !thinking.isEmpty()) {
            events.add(new ThinkingDelta(thinking));
        }
        String text = result.getOutput().getText();
        if (text != null && !text.isEmpty()) {
            events.add(new ContentDelta(text));
        }
        if (result.getOutput().hasToolCalls()) {
            events.add(new ToolCallsRequested(result.getOutput().getToolCalls().stream().map(OllamaGateway::toToolCall).toList()));
        }
        String reason = result.getMetadata().getFinishReason();
        if (reason != null && !reason.isEmpty()) {
            Usage usage = chunk.getMetadata().getUsage();
            events.add(new Finished(
                    reason.equals("length") ? FinishReason.LENGTH : FinishReason.STOP,
                    usage.getPromptTokens(),
                    usage.getCompletionTokens()));
        }
        return events;
    }

    /** Ollama gives no ids, so one is made up to pair the call with its result. */
    private static ToolCall toToolCall(AssistantMessage.ToolCall call) {
        String id = call.id() == null || call.id().isBlank() ? UUID.randomUUID().toString() : call.id();
        JsonNode arguments;
        try {
            arguments = call.arguments() == null || call.arguments().isBlank() ? JSON.createObjectNode() : JSON.readTree(call.arguments());
        } catch (JacksonException e) {
            // Kept as written, so that the check rejects it and the model hears why.
            arguments = JSON.getNodeFactory().stringNode(call.arguments());
        }
        return new ToolCall(id, call.name(), arguments);
    }

    private static List<LLMEvent> joinDeltas(List<LLMEvent> batch) {
        List<LLMEvent> joined = new ArrayList<>();
        for (LLMEvent event : batch) {
            LLMEvent last = joined.isEmpty() ? null : joined.getLast();
            if (last instanceof ContentDelta(String before) && event instanceof ContentDelta(String more)) {
                joined.set(joined.size() - 1, new ContentDelta(before + more));
            } else if (last instanceof ThinkingDelta(String before) && event instanceof ThinkingDelta(String more)) {
                joined.set(joined.size() - 1, new ThinkingDelta(before + more));
            } else {
                joined.add(event);
            }
        }
        return joined;
    }

    /** MODEL_UNAVAILABLE makes the web app say "start Ollama", so it is only for an Ollama that isn't there. */
    private static RuntimeException translate(RuntimeException e, Model model) {
        for (Throwable cause = e; cause != null; cause = cause.getCause()) {
            if (cause instanceof WebClientResponseException response) {
                return response.getStatusCode().value() == 404
                        ? new ApiException(ErrorCode.MODEL_NOT_FOUND, "%s isn't installed. Run \"ollama pull %s\", then retry."
                                .formatted(model.displayName(), model.runtimeModel()), e)
                        : new ApiException(ErrorCode.INTERNAL,
                                "Ollama couldn't run %s. Your message is saved, so you can retry.".formatted(model.displayName()), e);
            }
            if (cause instanceof TimeoutException) {
                return new ApiException(ErrorCode.INTERNAL, "The model stopped responding. Your message is saved, so you can retry.", e);
            }
            if (cause instanceof WebClientException || cause instanceof IOException) {
                return new ApiException(ErrorCode.MODEL_UNAVAILABLE, "Can't reach the model. Start Ollama, then retry. Your message is saved.", e);
            }
        }
        return e;
    }
}
