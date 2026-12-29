package in.codefarm.ai.conversation.repository;

import in.codefarm.ai.conversation.entity.ConversationEntity;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Collection;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
public class ConversationListQuery {

    /** @param leaf where the chat ends now, or null if it is empty */
    public record Row(ConversationEntity conversation, Leaf leaf) {}

    public record Leaf(String text, boolean answer, UUID activeGenerationId) {}

    /** The last chat of the previous page. Both values, because two chats can share a time. */
    public record Position(Instant updatedAt, UUID id) {}

    private static final String SELECT = """
            SELECT c.*, leaf.id AS leaf_id, leaf.role = 'ASSISTANT' AS leaf_is_answer,
                   left(leaf.content_text, 140) AS leaf_text,
                   CASE WHEN leaf.status IN ('PENDING', 'STREAMING') THEN leaf.generation_id END AS active_generation_id
            FROM conversations c
            LEFT JOIN messages leaf ON leaf.id = c.active_leaf_message_id
            WHERE c.user_id = :userId
            """;

    private final JdbcClient jdbc;

    public ConversationListQuery(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    /** The user's chats among these, by id. Temporary chats too. */
    public Map<UUID, String> titles(UUID userId, Collection<UUID> ids) {
        if (ids.isEmpty()) {
            return Map.of();
        }
        Map<UUID, String> titles = new HashMap<>();
        jdbc.sql("SELECT id, title FROM conversations WHERE user_id = :userId AND id IN (:ids)")
                .param("userId", userId)
                .param("ids", List.copyOf(ids))
                .query((rs, n) -> titles.put(rs.getObject("id", UUID.class), rs.getString("title")))
                .list();
        return titles;
    }

    public Row find(UUID userId, UUID conversationId) {
        return jdbc.sql(SELECT + " AND c.id = :id")
                .param("userId", userId)
                .param("id", conversationId)
                .query(ConversationListQuery::toRow)
                .optional()
                .orElse(null);
    }

    /** Most recently updated first. Temporary chats are never listed. */
    public List<Row> list(UUID userId, ConversationEntity.Status status, UUID projectId, Position after, int limit) {
        return jdbc.sql(SELECT + """
                         AND c.status = :status AND NOT c.is_temporary
                         AND (CAST(:projectId AS uuid) IS NULL OR c.project_id = CAST(:projectId AS uuid))
                         AND (CAST(:afterId AS uuid) IS NULL
                              OR (c.updated_at, c.id) < (CAST(:afterTime AS timestamptz), CAST(:afterId AS uuid)))
                        ORDER BY c.updated_at DESC, c.id DESC
                        LIMIT :limit
                        """)
                .param("userId", userId)
                .param("status", status.name())
                .param("projectId", projectId)
                .param("afterId", after == null ? null : after.id())
                .param("afterTime", after == null ? null : after.updatedAt().atOffset(ZoneOffset.UTC))
                .param("limit", limit)
                .query(ConversationListQuery::toRow)
                .list();
    }

    /** Those of the chats that belong to the user, in no particular order. */
    public List<Row> findAll(UUID userId, List<UUID> conversationIds) {
        if (conversationIds.isEmpty()) {
            return List.of();
        }
        return jdbc.sql(SELECT + " AND c.id IN (:ids)")
                .param("userId", userId)
                .param("ids", conversationIds)
                .query(ConversationListQuery::toRow)
                .list();
    }

    private static Row toRow(ResultSet rs, int rowNumber) throws SQLException {
        ConversationEntity conversation = new ConversationEntity(
                rs.getObject("id", UUID.class),
                rs.getObject("user_id", UUID.class),
                rs.getString("title"),
                ConversationEntity.TitleSource.valueOf(rs.getString("title_source")),
                ConversationEntity.Status.valueOf(rs.getString("status")),
                rs.getBoolean("is_temporary"),
                rs.getString("default_model_id"),
                rs.getObject("active_leaf_message_id", UUID.class),
                rs.getObject("project_id", UUID.class),
                rs.getObject("assistant_id", UUID.class),
                rs.getObject("created_at", OffsetDateTime.class).toInstant(),
                rs.getObject("updated_at", OffsetDateTime.class).toInstant());
        Leaf leaf = rs.getObject("leaf_id") == null
                ? null
                : new Leaf(
                        rs.getString("leaf_text"),
                        rs.getBoolean("leaf_is_answer"),
                        rs.getObject("active_generation_id", UUID.class));
        return new Row(conversation, leaf);
    }
}
