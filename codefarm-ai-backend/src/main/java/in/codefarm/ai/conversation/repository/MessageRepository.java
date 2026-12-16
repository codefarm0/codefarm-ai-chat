package in.codefarm.ai.conversation.repository;

import in.codefarm.ai.conversation.ContentPart;
import in.codefarm.ai.conversation.MessageRole;
import in.codefarm.ai.conversation.MessageStatus;
import in.codefarm.ai.conversation.Rating;
import in.codefarm.ai.conversation.entity.MessageEntity;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.Arrays;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

@Repository
public class MessageRepository {

    /**
     * @param siblingIds every version of this message, itself included, oldest first
     * @param rating null if the user hasn't rated it
     */
    public record ThreadRow(MessageEntity message, List<UUID> siblingIds, Rating rating) {}

    /** The ids of a send: the user's message and the first answer to it. */
    public record TurnRow(UUID userMessageId, UUID assistantMessageId, UUID generationId) {}

    /** @param id null for the first message of a chat */
    public record MessageParent(UUID id) {}

    private static final TypeReference<List<ContentPart>> CONTENT = new TypeReference<>() {};

    private final JdbcClient jdbc;
    private final JsonMapper json;

    public MessageRepository(JdbcClient jdbc, JsonMapper json) {
        this.jdbc = jdbc;
        this.json = json;
    }

    /** Postgres chooses the id and the time, so {@code message.id()} and {@code createdAt()} are ignored. */
    public UUID insert(MessageEntity message) {
        return jdbc.sql("""
                        INSERT INTO messages (conversation_id, parent_message_id, client_message_id, role, content,
                                              content_text, status, model_id, generation_id, created_at, updated_at)
                        VALUES (:conversationId, :parentMessageId, :clientMessageId, :role, CAST(:content AS jsonb),
                                :contentText, :status, :modelId, :generationId, clock_timestamp(), clock_timestamp())
                        RETURNING id
                        """)
                .param("conversationId", message.conversationId())
                .param("parentMessageId", message.parentMessageId())
                .param("clientMessageId", message.clientMessageId())
                .param("role", message.role().name())
                .param("content", toJson(message.content()))
                .param("contentText", ContentPart.plainText(message.content()))
                .param("status", message.status().name())
                .param("modelId", message.modelId())
                .param("generationId", message.generationId())
                .query(UUID.class)
                .single();
    }

    public void update(UUID messageId, List<ContentPart> content, MessageStatus status) {
        jdbc.sql("""
                        UPDATE messages
                        SET content = CAST(:content AS jsonb), content_text = :contentText, status = :status, updated_at = now()
                        WHERE id = :id
                        """)
                .param("id", messageId)
                .param("content", toJson(content))
                .param("contentText", ContentPart.plainText(content))
                .param("status", status.name())
                .update();
    }

    public void updateStatus(UUID messageId, MessageStatus status) {
        jdbc.sql("UPDATE messages SET status = :status, updated_at = now() WHERE id = :id")
                .param("id", messageId)
                .param("status", status.name())
                .update();
    }

    /** Walks up the tree from a message to the first one, and returns them in reading order. */
    public List<ThreadRow> threadTo(UUID messageId) {
        return jdbc.sql("""
                        WITH RECURSIVE thread AS (
                            SELECT m.*, 0 AS distance FROM messages m WHERE m.id = :id
                            UNION ALL
                            SELECT parent.*, child.distance + 1
                            FROM thread child
                            JOIN messages parent ON parent.id = child.parent_message_id
                        )
                        SELECT t.*, (SELECT array_agg(s.id ORDER BY s.created_at, s.id)
                                     FROM messages s
                                     WHERE s.conversation_id = t.conversation_id
                                       AND s.parent_message_id IS NOT DISTINCT FROM t.parent_message_id) AS sibling_ids,
                               (SELECT f.rating FROM message_feedback f WHERE f.message_id = t.id) AS rating
                        FROM thread t
                        ORDER BY t.distance DESC
                        """)
                .param("id", messageId)
                .query(this::toThreadRow)
                .list();
    }

    /** Where a branch ends, if you always follow the newest version. Empty if the message isn't in this chat. */
    public Optional<UUID> findEndOfBranch(UUID conversationId, UUID messageId) {
        return jdbc.sql("""
                        WITH RECURSIVE branch AS (
                            SELECT m.id, 0 AS distance FROM messages m
                            WHERE m.id = :id AND m.conversation_id = :conversationId
                            UNION ALL
                            SELECT newest.id, branch.distance + 1
                            FROM branch
                            CROSS JOIN LATERAL (
                                SELECT child.id FROM messages child
                                WHERE child.conversation_id = :conversationId AND child.parent_message_id = branch.id
                                ORDER BY child.created_at DESC, child.id DESC
                                LIMIT 1
                            ) newest
                        )
                        SELECT id FROM branch ORDER BY distance DESC LIMIT 1
                        """)
                .param("id", messageId)
                .param("conversationId", conversationId)
                .query(UUID.class)
                .optional();
    }

    /** Empty if there is no such message, or if it is in somebody else's chat. */
    public Optional<UUID> findConversationId(UUID messageId, UUID userId) {
        return jdbc.sql("""
                        SELECT c.id FROM messages m JOIN conversations c ON c.id = m.conversation_id
                        WHERE m.id = :id AND c.user_id = :userId
                        """)
                .param("id", messageId)
                .param("userId", userId)
                .query(UUID.class)
                .optional();
    }

    /** What a question follows. Empty if the message isn't a question. */
    public Optional<MessageParent> findParentOfQuestion(UUID messageId) {
        return jdbc.sql("SELECT parent_message_id AS id FROM messages WHERE id = :id AND role = 'USER'")
                .param("id", messageId)
                .query(MessageParent.class)
                .optional();
    }

    /** The question an answer belongs to. Empty if the message isn't an answer. */
    public Optional<UUID> findQuestionOf(UUID answerId) {
        return jdbc.sql("SELECT parent_message_id FROM messages WHERE id = :id AND role = 'ASSISTANT'")
                .param("id", answerId)
                .query(UUID.class)
                .optional();
    }

    public Optional<String> findModelId(UUID messageId) {
        return jdbc.sql("SELECT model_id FROM messages WHERE id = :id AND model_id IS NOT NULL")
                .param("id", messageId)
                .query(String.class)
                .optional();
    }

    public boolean isAnswerIn(UUID conversationId, UUID messageId) {
        return jdbc.sql("""
                        SELECT EXISTS (SELECT 1 FROM messages
                                       WHERE id = :id AND conversation_id = :conversationId AND role = 'ASSISTANT')
                        """)
                .param("id", messageId)
                .param("conversationId", conversationId)
                .query(Boolean.class)
                .single();
    }

    public Optional<TurnRow> findTurn(UUID conversationId, UUID clientMessageId) {
        return jdbc.sql("""
                        SELECT question.id AS user_message_id, answer.id AS assistant_message_id, answer.generation_id
                        FROM messages question
                        JOIN messages answer ON answer.conversation_id = question.conversation_id
                                            AND answer.parent_message_id = question.id
                        WHERE question.conversation_id = :conversationId AND question.client_message_id = :clientMessageId
                        ORDER BY answer.created_at, answer.id
                        LIMIT 1
                        """)
                .param("conversationId", conversationId)
                .param("clientMessageId", clientMessageId)
                .query(TurnRow.class)
                .optional();
    }

    private ThreadRow toThreadRow(ResultSet rs, int rowNumber) throws SQLException {
        MessageEntity message = new MessageEntity(
                rs.getObject("id", UUID.class),
                rs.getObject("conversation_id", UUID.class),
                rs.getObject("parent_message_id", UUID.class),
                rs.getObject("client_message_id", UUID.class),
                MessageRole.valueOf(rs.getString("role")),
                json.readValue(rs.getString("content"), CONTENT),
                MessageStatus.valueOf(rs.getString("status")),
                rs.getString("model_id"),
                rs.getObject("generation_id", UUID.class),
                rs.getObject("created_at", OffsetDateTime.class).toInstant());
        String rating = rs.getString("rating");
        return new ThreadRow(
                message,
                Arrays.asList((UUID[]) rs.getArray("sibling_ids").getArray()),
                rating == null ? null : Rating.valueOf(rating));
    }

    private String toJson(List<ContentPart> content) {
        return json.writerFor(CONTENT).writeValueAsString(content);
    }
}
