package in.codefarm.ai.conversation.repository;

import in.codefarm.ai.conversation.entity.ConversationEntity;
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

    /** Also names the chat, if it has no name yet. */
    @Modifying
    @Query("""
            UPDATE conversations
            SET active_leaf_message_id = :leafId,
                updated_at = now(),
                title = CASE WHEN title_source = 'DEFAULT' THEN :title ELSE title END,
                title_source = CASE WHEN title_source = 'DEFAULT' THEN 'GENERATED' ELSE title_source END
            WHERE id = :id
            """)
    void moveToNewTurn(UUID id, UUID leafId, String title);

    @Modifying
    @Query("UPDATE conversations SET active_leaf_message_id = :leafId, updated_at = now() WHERE id = :id")
    void moveTo(UUID id, UUID leafId);
}
