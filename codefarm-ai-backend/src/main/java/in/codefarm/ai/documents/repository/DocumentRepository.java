package in.codefarm.ai.documents.repository;

import in.codefarm.ai.documents.DocumentErrorCode;
import in.codefarm.ai.documents.DocumentStage;
import in.codefarm.ai.documents.entity.DocumentEntity;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
public class DocumentRepository {

    /** A file that was deleted or started again in the meantime must not change. */
    private static final String SAME_RUN = " WHERE id = :id AND run_id = :runId AND status = 'PROCESSING'";

    private final JdbcClient jdbc;

    public DocumentRepository(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    /** Newest first. */
    public List<DocumentEntity> findAll(UUID userId) {
        return jdbc.sql("SELECT * FROM documents WHERE user_id = :userId ORDER BY created_at DESC, id DESC")
                .param("userId", userId)
                .query(DocumentEntity.class)
                .list();
    }

    public Optional<DocumentEntity> find(UUID userId, UUID id) {
        return jdbc.sql("SELECT * FROM documents WHERE id = :id AND user_id = :userId")
                .param("id", id)
                .param("userId", userId)
                .query(DocumentEntity.class)
                .optional();
    }

    public boolean nameExists(UUID userId, String fileName) {
        return jdbc.sql("SELECT EXISTS (SELECT FROM documents WHERE user_id = :userId AND file_name = :fileName)")
                .param("userId", userId)
                .param("fileName", fileName)
                .query(Boolean.class)
                .single();
    }

    /** Throws {@code DuplicateKeyException} if the name is taken. */
    public DocumentEntity insert(UUID id, UUID userId, String fileName, String mimeType, long sizeBytes, String storageKey) {
        return jdbc.sql("""
                        INSERT INTO documents (id, user_id, file_name, mime_type, size_bytes, storage_key)
                        VALUES (:id, :userId, :fileName, :mimeType, :sizeBytes, :storageKey)
                        RETURNING *
                        """)
                .param("id", id)
                .param("userId", userId)
                .param("fileName", fileName)
                .param("mimeType", mimeType)
                .param("sizeBytes", sizeBytes)
                .param("storageKey", storageKey)
                .query(DocumentEntity.class)
                .single();
    }

    /** Returns the storage key of the original, or nothing if there is no such file. */
    public Optional<String> delete(UUID userId, UUID id) {
        return jdbc.sql("DELETE FROM documents WHERE id = :id AND user_id = :userId RETURNING storage_key")
                .param("id", id)
                .param("userId", userId)
                .query(String.class)
                .optional();
    }

    /** Back to the beginning. Empty if it is being processed already. */
    public Optional<DocumentEntity> restart(UUID userId, UUID id) {
        return jdbc.sql("""
                        UPDATE documents
                        SET status = 'PROCESSING', stage = 'QUEUED', run_id = uuidv7(), chunks_total = NULL, chunks_done = 0,
                            error_code = NULL, error_detail = NULL, updated_at = now()
                        WHERE id = :id AND user_id = :userId AND status <> 'PROCESSING'
                        RETURNING *
                        """)
                .param("id", id)
                .param("userId", userId)
                .query(DocumentEntity.class)
                .optional();
    }

    public Optional<DocumentEntity> findRun(UUID id, UUID runId) {
        return jdbc.sql("SELECT * FROM documents" + SAME_RUN)
                .param("id", id)
                .param("runId", runId)
                .query(DocumentEntity.class)
                .optional();
    }

    public boolean setStage(UUID id, UUID runId, DocumentStage stage) {
        return jdbc.sql("UPDATE documents SET stage = :stage, updated_at = now()" + SAME_RUN)
                .param("stage", stage.name())
                .param("id", id)
                .param("runId", runId)
                .update() == 1;
    }

    /** Also locks the row, so that a delete or a retry waits until the new chunks are saved. */
    public boolean startEmbedding(UUID id, UUID runId, Integer pageCount, int chunksTotal) {
        return jdbc.sql("""
                        UPDATE documents SET stage = 'EMBEDDING', page_count = :pageCount, chunks_total = :total, updated_at = now()
                        """ + SAME_RUN)
                .param("pageCount", pageCount)
                .param("total", chunksTotal)
                .param("id", id)
                .param("runId", runId)
                .update() == 1;
    }

    public boolean addDone(UUID id, UUID runId, int chunks) {
        return jdbc.sql("UPDATE documents SET chunks_done = chunks_done + :chunks, updated_at = now()" + SAME_RUN)
                .param("chunks", chunks)
                .param("id", id)
                .param("runId", runId)
                .update() == 1;
    }

    public void markReady(UUID id, UUID runId) {
        jdbc.sql("UPDATE documents SET status = 'READY', stage = NULL, updated_at = now()" + SAME_RUN)
                .param("id", id)
                .param("runId", runId)
                .update();
    }

    public void markFailed(UUID id, UUID runId, DocumentErrorCode code, String detail) {
        jdbc.sql("""
                        UPDATE documents
                        SET status = 'FAILED', stage = NULL, error_code = :code, error_detail = :detail, updated_at = now()
                        """ + SAME_RUN)
                .param("code", code.name())
                .param("detail", detail)
                .param("id", id)
                .param("runId", runId)
                .update();
    }
}
