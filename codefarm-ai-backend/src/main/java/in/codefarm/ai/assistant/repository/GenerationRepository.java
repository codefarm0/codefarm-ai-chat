package in.codefarm.ai.assistant.repository;

import in.codefarm.ai.assistant.GenerationStatus;
import in.codefarm.ai.assistant.Truncation;
import in.codefarm.ai.assistant.entity.GenerationEntity;
import in.codefarm.ai.common.ErrorCode;
import in.codefarm.ai.context.AssembledContext;
import in.codefarm.ai.llm.LLMEvent;
import in.codefarm.ai.llm.Model;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import tools.jackson.databind.json.JsonMapper;

@Repository
public class GenerationRepository {

    private final JdbcClient jdbc;
    private final JsonMapper json;

    public GenerationRepository(JdbcClient jdbc, JsonMapper json) {
        this.jdbc = jdbc;
        this.json = json;
    }

    /** @param assistantId who answers, or null for the general assistant */
    public void insertQueued(UUID id, UUID userId, UUID conversationId, UUID answerId, Model model, UUID assistantId) {
        jdbc.sql("""
                        INSERT INTO generations (id, user_id, conversation_id, assistant_message_id, model_id, status,
                                                 runtime_model, num_ctx, keep_alive, assistant_id, queued_at)
                        VALUES (:id, :userId, :conversationId, :answerId, :modelId, 'QUEUED',
                                :runtimeModel, :numCtx, :keepAlive, :assistantId, now())
                        """)
                .param("assistantId", assistantId)
                .param("id", id)
                .param("userId", userId)
                .param("conversationId", conversationId)
                .param("answerId", answerId)
                .param("modelId", model.id())
                .param("runtimeModel", model.runtimeModel())
                .param("numCtx", model.contextWindow())
                .param("keepAlive", model.keepAlive())
                .update();
    }

    public Optional<GenerationEntity> findByIdAndUserId(UUID id, UUID userId) {
        return jdbc.sql("SELECT *, CAST(context_manifest AS text) AS manifest FROM generations WHERE id = :id AND user_id = :userId")
                .param("id", id)
                .param("userId", userId)
                .query(GenerationEntity.class)
                .optional();
    }

    /** Returns false if it no longer exists. */
    public boolean markStarted(UUID id, Instant at, AssembledContext context) {
        return jdbc.sql("""
                        UPDATE generations
                        SET status = 'RUNNING', started_at = :at, estimated_prompt_tokens = :estimate,
                            prompt_version = :promptVersion, context_manifest = CAST(:manifest AS jsonb)
                        WHERE id = :id
                        """)
                .param("estimate", context.manifest().estimatedPromptTokens())
                .param("promptVersion", context.promptVersion())
                .param("manifest", json.writeValueAsString(context.manifest()))
                .param("id", id)
                .param("at", utc(at))
                .update() == 1;
    }

    public void markCompleted(UUID id, LLMEvent.Finished finished, Truncation truncation, Instant firstTokenAt, Instant at) {
        jdbc.sql("""
                        UPDATE generations
                        SET status = 'COMPLETED', finish_reason = :reason, prompt_tokens = :promptTokens,
                            completion_tokens = :completionTokens, truncation = :truncation, first_token_at = :firstTokenAt, completed_at = :at
                        WHERE id = :id
                        """)
                .param("id", id)
                .param("reason", finished.reason().name())
                .param("promptTokens", finished.promptTokens())
                .param("completionTokens", finished.completionTokens())
                .param("truncation", truncation.name())
                .param("firstTokenAt", utc(firstTokenAt))
                .param("at", utc(at))
                .update();
    }

    /** For every end except a complete answer. Code and detail are null if the user stopped it. */
    public void markEnded(UUID id, GenerationStatus status, ErrorCode code, String detail, Instant firstTokenAt, Instant at) {
        jdbc.sql("""
                        UPDATE generations
                        SET status = :status, error_code = :code, error_detail = :detail,
                            first_token_at = :firstTokenAt, completed_at = :at
                        WHERE id = :id
                        """)
                .param("id", id)
                .param("status", status.name())
                .param("code", code == null ? null : code.name())
                .param("detail", detail)
                .param("firstTokenAt", utc(firstTokenAt))
                .param("at", utc(at))
                .update();
    }

    /** While a tool waits for the user, and back. The model is free meanwhile. */
    public void markWaiting(UUID id, boolean waiting) {
        jdbc.sql("UPDATE generations SET status = :status WHERE id = :id AND status IN ('RUNNING', 'AWAITING_APPROVAL')")
                .param("status", waiting ? "AWAITING_APPROVAL" : "RUNNING")
                .param("id", id)
                .update();
    }

    /** Ends everything that was active, and returns the answers it belonged to. */
    public List<UUID> interruptActive(String detail) {
        return jdbc.sql("""
                        UPDATE generations
                        SET status = 'INTERRUPTED', error_code = 'INTERRUPTED', error_detail = :detail, completed_at = now()
                        WHERE status IN ('QUEUED', 'RUNNING', 'AWAITING_APPROVAL')
                        RETURNING assistant_message_id
                        """)
                .param("detail", detail)
                .query(UUID.class)
                .list();
    }

    private static OffsetDateTime utc(Instant instant) {
        return instant == null ? null : instant.atOffset(ZoneOffset.UTC);
    }
}
