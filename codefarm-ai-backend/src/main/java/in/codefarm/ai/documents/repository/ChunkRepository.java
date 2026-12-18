package in.codefarm.ai.documents.repository;

import in.codefarm.ai.documents.entity.ChunkEntity;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
public class ChunkRepository {

    private static final int BATCH = 200;

    private final JdbcClient jdbc;
    private final JdbcTemplate template;

    public ChunkRepository(JdbcClient jdbc, JdbcTemplate template) {
        this.jdbc = jdbc;
        this.template = template;
    }

    public record NewChunk(String content, String heading, Integer page) {}

    /** Their embeddings go with the old ones. */
    public void replaceAll(UUID userId, UUID documentId, List<NewChunk> chunks) {
        jdbc.sql("DELETE FROM document_chunks WHERE document_id = :id").param("id", documentId).update();
        int[] index = {0};
        template.batchUpdate("""
                INSERT INTO document_chunks (user_id, document_id, chunk_index, content, heading, page) VALUES (?, ?, ?, ?, ?, ?)
                """, chunks, BATCH, (statement, chunk) -> {
            statement.setObject(1, userId);
            statement.setObject(2, documentId);
            statement.setInt(3, index[0]++);
            statement.setString(4, chunk.content());
            statement.setString(5, chunk.heading());
            statement.setObject(6, chunk.page(), java.sql.Types.INTEGER);
        });
    }

    public List<ChunkEntity> findWithoutEmbedding(UUID documentId, int limit) {
        return jdbc.sql("""
                        SELECT c.id, c.content, c.heading FROM document_chunks c
                        WHERE c.document_id = :id AND NOT EXISTS (SELECT FROM chunk_embeddings_768 e WHERE e.chunk_id = c.id)
                        ORDER BY c.chunk_index
                        LIMIT :limit
                        """)
                .param("id", documentId)
                .param("limit", limit)
                .query(ChunkEntity.class)
                .list();
    }

    public void saveEmbeddings(String model, List<ChunkEntity> chunks, List<float[]> embeddings) {
        int[] index = {0};
        template.batchUpdate("INSERT INTO chunk_embeddings_768 (chunk_id, model, embedding) VALUES (?, ?, ?::vector)",
                chunks, BATCH, (statement, chunk) -> {
            statement.setObject(1, chunk.id());
            statement.setString(2, model);
            statement.setString(3, Arrays.toString(embeddings.get(index[0]++)));
        });
    }
}
