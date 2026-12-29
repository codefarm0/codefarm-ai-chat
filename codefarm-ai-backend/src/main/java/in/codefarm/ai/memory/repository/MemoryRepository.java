package in.codefarm.ai.memory.repository;

import in.codefarm.ai.memory.dto.MemoryOrigin;
import in.codefarm.ai.memory.dto.MemoryStatus;
import java.time.Instant;
import java.util.Arrays;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/** Every query is for one user. */
@Repository
public class MemoryRepository {

    /** @param sourceConversationId null if added by hand, or its chat is gone */
    public record MemoryRow(
            UUID id, String content, MemoryOrigin origin, MemoryStatus status, UUID sourceConversationId, Instant createdAt, Instant updatedAt) {}

    /** @param similarity null if it has no vector of this model, or the request had none */
    public record Match(UUID id, String content, Double similarity, boolean sharesWords) {}

    public record Unembedded(UUID id, String content) {}

    private static final String COLUMNS =
            "id, content, origin, status, source_conversation_id, created_at, updated_at";

    private final JdbcClient jdbc;

    public MemoryRepository(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    /** Newest first. */
    public List<MemoryRow> findAll(UUID userId) {
        return jdbc.sql("SELECT " + COLUMNS + " FROM memories WHERE user_id = :userId ORDER BY created_at DESC, id DESC")
                .param("userId", userId)
                .query(MemoryRow.class)
                .list();
    }

    public Optional<MemoryRow> find(UUID userId, UUID id) {
        return jdbc.sql("SELECT " + COLUMNS + " FROM memories WHERE id = :id AND user_id = :userId")
                .param("id", id)
                .param("userId", userId)
                .query(MemoryRow.class)
                .optional();
    }

    /** The same text in any case. */
    public Optional<MemoryRow> findSame(UUID userId, String content) {
        return jdbc.sql("SELECT " + COLUMNS + " FROM memories WHERE user_id = :userId AND lower(content) = lower(:content)")
                .param("userId", userId)
                .param("content", content)
                .query(MemoryRow.class)
                .optional();
    }

    /** Returns empty if the same memory exists already, which the unique index decides. */
    public Optional<MemoryRow> insert(
            UUID userId, String content, MemoryOrigin origin, MemoryStatus status, UUID conversationId, UUID messageId) {
        return jdbc.sql("""
                        INSERT INTO memories (user_id, content, origin, status, source_conversation_id, source_message_id)
                        VALUES (:userId, :content, :origin, :status, :conversationId, :messageId)
                        ON CONFLICT DO NOTHING
                        RETURNING\s""" + COLUMNS)
                .param("userId", userId)
                .param("content", content)
                .param("origin", origin.name())
                .param("status", status.name())
                .param("conversationId", conversationId)
                .param("messageId", messageId)
                .query(MemoryRow.class)
                .optional();
    }

    /** A changed text needs a new vector, so the old one is dropped. */
    public void updateContent(UUID userId, UUID id, String content) {
        jdbc.sql("""
                        UPDATE memories SET content = :content, embedding = NULL, embedding_model = NULL, updated_at = now()
                        WHERE id = :id AND user_id = :userId
                        """)
                .param("content", content)
                .param("id", id)
                .param("userId", userId)
                .update();
    }

    public void updateStatus(UUID userId, UUID id, MemoryStatus status) {
        jdbc.sql("UPDATE memories SET status = :status, updated_at = now() WHERE id = :id AND user_id = :userId")
                .param("status", status.name())
                .param("id", id)
                .param("userId", userId)
                .update();
    }

    public boolean delete(UUID userId, UUID id) {
        return jdbc.sql("DELETE FROM memories WHERE id = :id AND user_id = :userId")
                .param("id", id)
                .param("userId", userId)
                .update() > 0;
    }

    public void deleteAll(UUID userId) {
        jdbc.sql("DELETE FROM memories WHERE user_id = :userId").param("userId", userId).update();
    }

    public int countActive(UUID userId) {
        return jdbc.sql("SELECT count(*) FROM memories WHERE user_id = :userId AND status = 'ACTIVE'")
                .param("userId", userId)
                .query(Integer.class)
                .single();
    }

    /**
     * Memories without a vector of this model.
     *
     * @param suggestions also suggestions, which are compared with new ones
     */
    public List<Unembedded> findUnembedded(UUID userId, String model, boolean suggestions, int limit) {
        return jdbc.sql("""
                        SELECT id, content FROM memories
                        WHERE user_id = :userId AND embedding_model IS DISTINCT FROM :model
                          AND (status = 'ACTIVE' OR (:suggestions AND status = 'CANDIDATE'))
                        ORDER BY created_at DESC
                        LIMIT :limit
                        """)
                .param("userId", userId)
                .param("model", model)
                .param("suggestions", suggestions)
                .param("limit", limit)
                .query(Unembedded.class)
                .list();
    }

    /** Only if the text is still the one that was embedded. */
    public void saveEmbedding(UUID userId, UUID id, String content, String model, float[] embedding) {
        jdbc.sql("""
                        UPDATE memories SET embedding = CAST(:embedding AS vector), embedding_model = :model
                        WHERE id = :id AND user_id = :userId AND content = :content
                        """)
                .param("embedding", Arrays.toString(embedding))
                .param("model", model)
                .param("id", id)
                .param("userId", userId)
                .param("content", content)
                .update();
    }

    /**
     * Every active memory, with how close it is to the request and whether they share a word that
     * says something. A user has few memories, so all of them are compared.
     *
     * @param embedding of the request, or null if the embedding model couldn't be used
     * @param statuses which memories to compare, by name
     */
    public List<Match> compare(UUID userId, String request, float[] embedding, String model, List<String> statuses) {
        return jdbc.sql("""
                        SELECT id, content,
                               CASE WHEN embedding_model = :model AND CAST(:embedding AS vector) IS NOT NULL
                                    THEN 1 - (embedding <=> CAST(:embedding AS vector)) END AS similarity,
                               search_vector @@ (SELECT coalesce(string_agg(quote_literal(lexeme), ' | '), '')::tsquery
                                                 FROM unnest(to_tsvector('english', search_words(:request)))) AS shares_words
                        FROM memories
                        WHERE user_id = :userId AND status IN (:statuses)
                        ORDER BY similarity DESC NULLS LAST, created_at DESC
                        """)
                .param("model", model)
                .param("embedding", embedding == null ? null : Arrays.toString(embedding))
                .param("request", request)
                .param("userId", userId)
                .param("statuses", statuses)
                .query(Match.class)
                .list();
    }
}
