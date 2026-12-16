package in.codefarm.ai.conversation.repository;

import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
public class ConversationSearchQuery {

    /** @param messageId the best message, or null if only the title matched */
    public record Hit(UUID conversationId, UUID messageId, String text) {}

    private final JdbcClient jdbc;

    public ConversationSearchQuery(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    /**
     * Finds chats that contain every word, or a word that starts with it, in the title or in any
     * message. The words may be in different messages.
     */
    public List<Hit> search(UUID userId, String text, int limit) {
        return jdbc.sql("""
                        WITH terms AS (
                            SELECT DISTINCT to_tsquery('simple', word || ':*') AS term
                            FROM regexp_split_to_table(search_words(:text), ' ') AS word
                            WHERE word <> '' AND numnode(to_tsquery('simple', word || ':*')) > 0
                        ), found AS (
                            SELECT c.id, t.term
                            FROM terms t
                            JOIN messages m ON m.search_vector @@ t.term
                            JOIN conversations c ON c.id = m.conversation_id
                            WHERE c.user_id = :userId
                            UNION
                            SELECT c.id, t.term
                            FROM terms t
                            JOIN conversations c ON to_tsvector('simple', search_words(c.title)) @@ t.term
                            WHERE c.user_id = :userId
                        ), complete AS (
                            SELECT id FROM found GROUP BY id HAVING count(*) = (SELECT count(*) FROM terms)
                        )
                        SELECT c.id AS conversation_id, best.id AS message_id, best.content_text AS text
                        FROM complete
                        JOIN conversations c ON c.id = complete.id AND NOT c.is_temporary
                        LEFT JOIN LATERAL (
                            SELECT m.id, m.content_text
                            FROM messages m
                            JOIN terms t ON m.search_vector @@ t.term
                            WHERE m.conversation_id = c.id
                            GROUP BY m.id
                            ORDER BY count(*) DESC, m.created_at, m.id
                            LIMIT 1
                        ) best ON true
                        ORDER BY c.updated_at DESC, c.id DESC
                        LIMIT :limit
                        """)
                .param("text", text)
                .param("userId", userId)
                .param("limit", limit)
                .query(Hit.class)
                .list();
    }
}
