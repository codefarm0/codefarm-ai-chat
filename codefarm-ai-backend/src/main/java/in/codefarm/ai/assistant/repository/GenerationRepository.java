package in.codefarm.ai.assistant.repository;

import in.codefarm.ai.assistant.entity.GenerationEntity;
import in.codefarm.ai.common.ErrorCode;
import in.codefarm.ai.llm.LLMEvent;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
public class GenerationRepository {

    private final JdbcClient jdbc;

    public GenerationRepository(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    public void insertQueued(UUID id, UUID userId, UUID conversationId, UUID answerId, String modelId, int estimatedPromptTokens) {
        jdbc.sql("""
                        INSERT INTO generations (id, user_id, conversation_id, assistant_message_id, model_id, status,
                                                 estimated_prompt_tokens, queued_at)
                        VALUES (:id, :userId, :conversationId, :answerId, :modelId, 'QUEUED', :estimate, now())
                        """)
                .param("id", id)
                .param("userId", userId)
                .param("conversationId", conversationId)
                .param("answerId", answerId)
                .param("modelId", modelId)
                .param("estimate", estimatedPromptTokens)
                .update();
    }

    public Optional<GenerationEntity> findByIdAndUserId(UUID id, UUID userId) {
        return jdbc.sql("SELECT * FROM generations WHERE id = :id AND user_id = :userId")
                .param("id", id)
                .param("userId", userId)
                .query(GenerationEntity.class)
                .optional();
    }

    public void markStarted(UUID id, Instant at) {
        jdbc.sql("UPDATE generations SET status = 'RUNNING', started_at = :at WHERE id = :id")
                .param("id", id)
                .param("at", utc(at))
                .update();
    }

    public void markCompleted(UUID id, LLMEvent.Finished finished, Instant firstTokenAt, Instant at) {
        jdbc.sql("""
                        UPDATE generations
                        SET status = 'COMPLETED', finish_reason = :reason, prompt_tokens = :promptTokens,
                            completion_tokens = :completionTokens, first_token_at = :firstTokenAt, completed_at = :at
                        WHERE id = :id
                        """)
                .param("id", id)
                .param("reason", finished.reason().name())
                .param("promptTokens", finished.promptTokens())
                .param("completionTokens", finished.completionTokens())
                .param("firstTokenAt", utc(firstTokenAt))
                .param("at", utc(at))
                .update();
    }

    public void markFailed(UUID id, ErrorCode code, String detail, Instant firstTokenAt, Instant at) {
        jdbc.sql("""
                        UPDATE generations
                        SET status = 'FAILED', error_code = :code, error_detail = :detail,
                            first_token_at = :firstTokenAt, completed_at = :at
                        WHERE id = :id
                        """)
                .param("id", id)
                .param("code", code.name())
                .param("detail", detail)
                .param("firstTokenAt", utc(firstTokenAt))
                .param("at", utc(at))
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
