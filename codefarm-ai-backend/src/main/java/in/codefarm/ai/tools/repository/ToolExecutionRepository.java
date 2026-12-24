package in.codefarm.ai.tools.repository;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** The audit trail. Each change of status checks the one before, so two decisions can't both win. */
@Repository
public class ToolExecutionRepository {

    /** What a decision found. */
    public record Row(UUID id, String name, JsonNode arguments, JsonNode editedArguments, String status, Instant expiresAt) {}

    private final JdbcClient jdbc;
    private final JsonMapper json;

    public ToolExecutionRepository(JdbcClient jdbc, JsonMapper json) {
        this.jdbc = jdbc;
        this.json = json;
    }

    public void insert(UUID id, UUID userId, UUID generationId, String name, JsonNode arguments, String status,
            String errorCode, String errorDetail, Instant expiresAt) {
        jdbc.sql("""
                        INSERT INTO tool_executions (id, user_id, generation_id, name, arguments, status, error_code, error_detail,
                                                     expires_at, completed_at)
                        VALUES (:id, :userId, :generationId, :name, CAST(:arguments AS jsonb), :status, :errorCode, :errorDetail,
                                :expiresAt, CASE WHEN :status = 'FAILED' THEN now() END)
                        """)
                .param("id", id)
                .param("userId", userId)
                .param("generationId", generationId)
                .param("name", name)
                .param("arguments", json.writeValueAsString(arguments))
                .param("status", status)
                .param("errorCode", errorCode)
                .param("errorDetail", errorDetail)
                .param("expiresAt", utc(expiresAt))
                .update();
    }

    public Optional<Row> find(UUID id, UUID userId) {
        return jdbc.sql("SELECT id, name, arguments, edited_arguments, status, expires_at FROM tool_executions WHERE id = :id AND user_id = :userId")
                .param("id", id)
                .param("userId", userId)
                .query((rs, n) -> new Row(
                        rs.getObject("id", UUID.class),
                        rs.getString("name"),
                        json.readTree(rs.getString("arguments")),
                        rs.getString("edited_arguments") == null ? null : json.readTree(rs.getString("edited_arguments")),
                        rs.getString("status"),
                        rs.getObject("expires_at", OffsetDateTime.class) == null ? null : rs.getObject("expires_at", OffsetDateTime.class).toInstant()))
                .optional();
    }

    /** False if it was decided already, has expired, or isn't this user's. */
    public boolean approve(UUID id, UUID userId, JsonNode edited) {
        return jdbc.sql("""
                        UPDATE tool_executions SET status = 'RUNNING', decided_at = now(), edited_arguments = CAST(:edited AS jsonb)
                        WHERE id = :id AND user_id = :userId AND status = 'AWAITING_APPROVAL' AND expires_at > now()
                        """)
                .param("id", id)
                .param("userId", userId)
                .param("edited", edited == null ? null : json.writeValueAsString(edited))
                .update() == 1;
    }

    public boolean reject(UUID id, UUID userId) {
        return jdbc.sql("""
                        UPDATE tool_executions SET status = 'REJECTED', decided_at = now(), completed_at = now()
                        WHERE id = :id AND user_id = :userId AND status = 'AWAITING_APPROVAL' AND expires_at > now()
                        """)
                .param("id", id)
                .param("userId", userId)
                .update() == 1;
    }

    /** For an approval that nobody answered, or an answer that was stopped while it waited. */
    public boolean endWaiting(UUID id, String status) {
        return jdbc.sql("""
                        UPDATE tool_executions SET status = :status, completed_at = now()
                        WHERE id = :id AND status = 'AWAITING_APPROVAL'
                        """)
                .param("id", id)
                .param("status", status)
                .update() == 1;
    }

    public void finish(UUID id, String status, String errorDetail, String summary, int durationMs) {
        jdbc.sql("""
                        UPDATE tool_executions
                        SET status = :status, error_detail = :errorDetail, summary = :summary, duration_ms = :durationMs, completed_at = now()
                        WHERE id = :id AND status = 'RUNNING'
                        """)
                .param("id", id)
                .param("status", status)
                .param("errorDetail", errorDetail)
                .param("summary", summary)
                .param("durationMs", durationMs)
                .update();
    }

    /** After a restart, nothing is waiting or running any more. */
    public int endAllActive() {
        return jdbc.sql("""
                        UPDATE tool_executions
                        SET status = CASE status WHEN 'AWAITING_APPROVAL' THEN 'EXPIRED' ELSE 'FAILED' END,
                            error_detail = 'The server restarted.', completed_at = now()
                        WHERE status IN ('AWAITING_APPROVAL', 'RUNNING')
                        """)
                .update();
    }

    private static OffsetDateTime utc(Instant instant) {
        return instant == null ? null : instant.atOffset(ZoneOffset.UTC);
    }
}
