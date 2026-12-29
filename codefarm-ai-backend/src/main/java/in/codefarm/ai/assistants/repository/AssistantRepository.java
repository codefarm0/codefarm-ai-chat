package in.codefarm.ai.assistants.repository;

import java.sql.Array;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/** Built-in assistants have no owner, and every user may read them. Every other row is read by its owner only. */
@Repository
public class AssistantRepository {

    /** @param prompt the prompt file of a built-in one, or null */
    public record AssistantRow(
            UUID id, UUID userId, String name, String description, String instructions, String prompt, String defaultModelId,
            List<String> allowedTools, Instant createdAt, Instant updatedAt) {

        public boolean builtIn() {
            return userId == null;
        }
    }

    private static final String COLUMNS =
            "id, user_id, name, description, instructions, prompt, default_model_id, allowed_tools, created_at, updated_at";

    private final JdbcClient jdbc;

    public AssistantRepository(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    /** Built-in ones first, then the user's own by name. */
    public List<AssistantRow> findAll(UUID userId) {
        return jdbc.sql("SELECT " + COLUMNS + " FROM assistants WHERE user_id IS NULL OR user_id = :userId"
                        + " ORDER BY user_id IS NOT NULL, lower(name), id")
                .param("userId", userId)
                .query(AssistantRepository::row)
                .list();
    }

    public Optional<AssistantRow> find(UUID userId, UUID id) {
        return jdbc.sql("SELECT " + COLUMNS + " FROM assistants WHERE id = :id AND (user_id IS NULL OR user_id = :userId)")
                .param("id", id)
                .param("userId", userId)
                .query(AssistantRepository::row)
                .optional();
    }

    public AssistantRow insert(UUID userId, String name, String description, String instructions, String defaultModelId, List<String> tools) {
        return jdbc.sql("""
                        INSERT INTO assistants (user_id, name, description, instructions, default_model_id, allowed_tools)
                        VALUES (:userId, :name, :description, :instructions, :model, CAST(:tools AS text[]))
                        RETURNING\s""" + COLUMNS)
                .param("userId", userId)
                .param("name", name)
                .param("description", description)
                .param("instructions", instructions)
                .param("model", defaultModelId)
                .param("tools", textArray(tools))
                .query(AssistantRepository::row)
                .single();
    }

    /** Only the user's own: a built-in row has no owner, so it never matches. */
    public void update(UUID userId, UUID id, String name, String description, String instructions, String defaultModelId, List<String> tools) {
        jdbc.sql("""
                        UPDATE assistants
                        SET name = :name, description = :description, instructions = :instructions,
                            default_model_id = :model, allowed_tools = CAST(:tools AS text[]), updated_at = now()
                        WHERE id = :id AND user_id = :userId
                        """)
                .param("name", name)
                .param("description", description)
                .param("instructions", instructions)
                .param("model", defaultModelId)
                .param("tools", textArray(tools))
                .param("id", id)
                .param("userId", userId)
                .update();
    }

    public void delete(UUID userId, UUID id) {
        jdbc.sql("DELETE FROM assistants WHERE id = :id AND user_id = :userId").param("id", id).param("userId", userId).update();
    }

    /** As Postgres reads an array literal: {"a","b"}. Tool names have no quotes or backslashes. */
    private static String textArray(List<String> values) {
        return "{" + String.join(",", values.stream().map(v -> "\"" + v + "\"").toList()) + "}";
    }

    private static AssistantRow row(ResultSet rs, int n) throws SQLException {
        Array tools = rs.getArray("allowed_tools");
        return new AssistantRow(
                rs.getObject("id", UUID.class),
                rs.getObject("user_id", UUID.class),
                rs.getString("name"),
                rs.getString("description"),
                rs.getString("instructions"),
                rs.getString("prompt"),
                rs.getString("default_model_id"),
                List.of((String[]) tools.getArray()),
                rs.getTimestamp("created_at").toInstant(),
                rs.getTimestamp("updated_at").toInstant());
    }
}
