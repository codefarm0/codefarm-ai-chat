package in.codefarm.ai.context.repository;

import in.codefarm.ai.context.entity.SummaryEntity;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
public class SummaryRepository {

    private final JdbcClient jdbc;

    public SummaryRepository(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    /** Those of all branches. */
    public List<SummaryEntity> findAll(UUID conversationId) {
        return jdbc.sql("SELECT through_message_id, content FROM conversation_summaries WHERE conversation_id = :id")
                .param("id", conversationId)
                .query(SummaryEntity.class)
                .list();
    }

    /** Does nothing if the chat was deleted while the summary was written. */
    public void save(SummaryEntity summary, String modelId, String promptVersion) {
        jdbc.sql("""
                        INSERT INTO conversation_summaries (conversation_id, through_message_id, content, model_id, prompt_version)
                        SELECT conversation_id, id, :content, :modelId, :promptVersion FROM messages WHERE id = :through
                        ON CONFLICT (through_message_id) DO UPDATE
                        SET content = excluded.content, model_id = excluded.model_id, prompt_version = excluded.prompt_version
                        """)
                .param("through", summary.throughMessageId())
                .param("content", summary.content())
                .param("modelId", modelId)
                .param("promptVersion", promptVersion)
                .update();
    }
}
