package in.codefarm.ai.conversation.repository;

import in.codefarm.ai.conversation.Rating;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
public class FeedbackRepository {

    private final JdbcClient jdbc;

    public FeedbackRepository(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    public void save(UUID userId, UUID messageId, Rating rating) {
        jdbc.sql("""
                        INSERT INTO message_feedback (message_id, user_id, rating) VALUES (:messageId, :userId, :rating)
                        ON CONFLICT (message_id) DO UPDATE SET rating = excluded.rating, created_at = now()
                        WHERE message_feedback.user_id = excluded.user_id
                        """)
                .param("messageId", messageId)
                .param("userId", userId)
                .param("rating", rating.name())
                .update();
    }

    public void delete(UUID userId, UUID messageId) {
        jdbc.sql("DELETE FROM message_feedback WHERE message_id = :messageId AND user_id = :userId")
                .param("messageId", messageId)
                .param("userId", userId)
                .update();
    }
}
