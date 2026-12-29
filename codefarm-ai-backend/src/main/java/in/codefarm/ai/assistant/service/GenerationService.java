package in.codefarm.ai.assistant.service;

import in.codefarm.ai.assistant.dto.EventPayload;
import in.codefarm.ai.assistant.dto.GenerationEvent;
import in.codefarm.ai.assistant.dto.GenerationResponse;
import in.codefarm.ai.assistant.dto.Usage;
import in.codefarm.ai.assistant.entity.GenerationEntity;
import in.codefarm.ai.assistant.repository.GenerationRepository;
import in.codefarm.ai.common.ApiException;
import in.codefarm.ai.common.ErrorCode;
import in.codefarm.ai.context.ContextManifest;
import java.util.Optional;
import java.util.UUID;
import org.springframework.stereotype.Service;
import tools.jackson.databind.json.JsonMapper;

@Service
public class GenerationService {

    private final GenerationRepository generations;
    private final GenerationStreams streams;
    private final GenerationRunner runner;
    private final JsonMapper json;

    GenerationService(GenerationRepository generations, GenerationStreams streams, GenerationRunner runner, JsonMapper json) {
        this.json = json;
        this.runner = runner;
        this.generations = generations;
        this.streams = streams;
    }

    public GenerationResponse get(UUID userId, UUID generationId) {
        return toResponse(find(userId, generationId));
    }

    /** Returns at once. The stream ends with {@code generation_cancelled} when the answer has stopped. */
    public GenerationResponse cancel(UUID userId, UUID generationId) {
        GenerationResponse generation = get(userId, generationId);
        if (!runner.cancel(generationId)) {
            throw new ApiException(ErrorCode.GENERATION_ENDED, "This answer has already ended.");
        }
        return generation;
    }

    /** Empty if the answer ended a while ago, or the server was restarted. Then use {@link #lastEvent}. */
    public Optional<GenerationStream> stream(UUID userId, UUID generationId) {
        find(userId, generationId);
        return streams.find(generationId);
    }

    /** The last event, made up again from the stored result. Empty while the answer is still active. */
    public Optional<GenerationEvent> lastEvent(UUID userId, UUID generationId) {
        GenerationEntity g = find(userId, generationId);
        return switch (g.status()) {
            case QUEUED, RUNNING, AWAITING_APPROVAL -> Optional.empty();
            case COMPLETED -> Optional.of(new GenerationEvent(
                    1, GenerationEvent.COMPLETED, new EventPayload.Completed(g.id(), g.finishReason())));
            case CANCELLED -> Optional.of(new GenerationEvent(1, GenerationEvent.CANCELLED, new EventPayload.Cancelled(g.id())));
            case FAILED, INTERRUPTED -> Optional.of(new GenerationEvent(
                    1, GenerationEvent.FAILED, new EventPayload.Failed(g.id(), g.errorCode(), g.errorDetail(), true)));
        };
    }

    private GenerationEntity find(UUID userId, UUID generationId) {
        return generations.findByIdAndUserId(generationId, userId)
                .orElseThrow(() -> new ApiException(ErrorCode.NOT_FOUND, "This answer doesn't exist."));
    }

    private GenerationResponse toResponse(GenerationEntity g) {
        Usage usage = g.promptTokens() == null
                ? null
                : Usage.of(g.promptTokens(), g.completionTokens(), g.estimatedPromptTokens(),
                        g.startedAt(), g.firstTokenAt(), g.completedAt());
        GenerationResponse.Options options = g.runtimeModel() == null
                ? null
                : new GenerationResponse.Options(g.runtimeModel(), g.numCtx(), g.keepAlive());
        return new GenerationResponse(g.id(), g.conversationId(), g.assistantMessageId(), g.modelId(), g.status(),
                g.finishReason(), g.errorCode(), g.errorDetail(),
                g.manifest() == null ? null : json.readValue(g.manifest(), ContextManifest.class), g.promptVersion(), g.assistantId(), options, g.truncation(), usage,
                g.queuedAt(), g.startedAt(), g.firstTokenAt(), g.completedAt());
    }
}
