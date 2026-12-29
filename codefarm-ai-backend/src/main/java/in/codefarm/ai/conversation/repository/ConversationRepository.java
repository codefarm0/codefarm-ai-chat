package in.codefarm.ai.conversation.repository;

import in.codefarm.ai.conversation.entity.ConversationEntity;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jdbc.repository.query.Modifying;
import org.springframework.data.jdbc.repository.query.Query;
import org.springframework.data.relational.core.sql.LockMode;
import org.springframework.data.relational.repository.Lock;
import org.springframework.data.repository.Repository;

/** There is deliberately no plain findById: a chat is always looked up together with its owner. */
public interface ConversationRepository extends Repository<ConversationEntity, UUID> {

    ConversationEntity save(ConversationEntity conversation);

    Optional<ConversationEntity> findByIdAndUserId(UUID id, UUID userId);

    @Lock(LockMode.PESSIMISTIC_WRITE)
    Optional<ConversationEntity> findWithLockByIdAndUserId(UUID id, UUID userId);

    /** Until a model has found a title, the chat is named after its first message. */
    @Modifying
    @Query("""
            UPDATE conversations
            SET active_leaf_message_id = :leafId,
                updated_at = now(),
                title = CASE WHEN title_source = 'DEFAULT' AND active_leaf_message_id IS NULL THEN :title ELSE title END
            WHERE id = :id
            """)
    void moveToNewTurn(UUID id, UUID leafId, String title);

    @Modifying
    @Query("UPDATE conversations SET active_leaf_message_id = :leafId, updated_at = now() WHERE id = :id")
    void moveTo(UUID id, UUID leafId);

    /** Looking at another version isn't activity, so {@code updated_at} stays. */
    @Modifying
    @Query("UPDATE conversations SET active_leaf_message_id = :leafId WHERE id = :id AND user_id = :userId")
    void showBranch(UUID id, UUID userId, UUID leafId);

    /** With their owners, so that each can be deleted like any other chat. */
    @Query("SELECT id, user_id FROM conversations WHERE is_temporary AND updated_at < :time")
    List<Expired> findTemporaryBefore(Instant time);

    record Expired(UUID id, UUID userId) {}

    /** Changes what isn't null. Returns 0 if the user has no such chat. */
    @Modifying
    @Query("""
            UPDATE conversations
            SET title = coalesce(CAST(:title AS text), title),
                title_source = CASE WHEN CAST(:title AS text) IS NULL THEN title_source ELSE 'USER' END,
                status = coalesce(CAST(:status AS text), status),
                default_model_id = coalesce(CAST(:modelId AS text), default_model_id),
                project_id = CASE WHEN :changeProject THEN CAST(:projectId AS uuid) ELSE project_id END,
                assistant_id = CASE WHEN :changeAssistant THEN CAST(:assistantId AS uuid) ELSE assistant_id END,
                updated_at = now()
            WHERE id = :id AND user_id = :userId
            """)
    int update(UUID id, UUID userId, String title, String status, String modelId, boolean changeProject, UUID projectId,
            boolean changeAssistant, UUID assistantId);

    /** Leaves {@code updated_at} alone, so that the chat doesn't jump to the top of the list. */
    @Modifying
    @Query("UPDATE conversations SET title = :title, title_source = 'GENERATED' WHERE id = :id AND title_source = 'DEFAULT'")
    void setGeneratedTitle(UUID id, String title);

    @Query("""
            SELECT active_leaf_message_id FROM conversations
            WHERE id = :id AND title_source = 'DEFAULT' AND NOT is_temporary AND active_leaf_message_id IS NOT NULL
            """)
    Optional<UUID> findLeafOfUntitled(UUID id);

    @Query("SELECT project_id FROM conversations WHERE id = :id AND project_id IS NOT NULL")
    Optional<UUID> findProjectId(UUID id);

    @Query("SELECT is_temporary FROM conversations WHERE id = :id")
    Optional<Boolean> findTemporary(UUID id);

    @Query("SELECT active_leaf_message_id FROM conversations WHERE id = :id AND active_leaf_message_id IS NOT NULL")
    Optional<UUID> findLeaf(UUID id);

    /** Messages and generations go with it. */
    @Modifying
    @Query("DELETE FROM conversations WHERE id = :id AND user_id = :userId")
    void delete(UUID id, UUID userId);
}
