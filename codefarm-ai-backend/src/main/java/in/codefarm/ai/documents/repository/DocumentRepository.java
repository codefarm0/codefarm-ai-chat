package in.codefarm.ai.documents.repository;

import in.codefarm.ai.documents.DocumentErrorCode;
import in.codefarm.ai.documents.DocumentStage;
import in.codefarm.ai.documents.Scope;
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

    /**
     * Newest first. Without a project: library, project and chat files, but not those of temporary
     * chats or those not sent yet. With one: only its files.
     */
    public List<DocumentEntity> findAll(UUID userId, UUID projectId) {
        return jdbc.sql("""
                        SELECT * FROM documents
                        WHERE user_id = :userId
                          AND CASE WHEN CAST(:projectId AS uuid) IS NULL
                                   THEN NOT (for_chat AND (conversation_id IS NULL OR in_temporary))
                                   ELSE project_id = CAST(:projectId AS uuid) END
                        ORDER BY created_at DESC, id DESC
                        """)
                .param("userId", userId)
                .param("projectId", projectId)
                .query(DocumentEntity.class)
                .list();
    }

    /** Until the transaction ends, so that two uploads can't both find a name free. */
    public void lockNames(UUID userId) {
        jdbc.sql("SELECT pg_advisory_xact_lock(hashtextextended(CAST(:userId AS text), 6))")
                .param("userId", userId)
                .query(Object.class)
                .single();
    }

    /** Chat files may share a name. Names are unique in a project, and in the library. */
    public boolean nameExists(UUID userId, UUID projectId, String fileName) {
        return jdbc.sql("""
                        SELECT EXISTS (SELECT FROM documents
                                       WHERE user_id = :userId AND NOT for_chat AND file_name = :fileName
                                         AND project_id IS NOT DISTINCT FROM CAST(:projectId AS uuid))
                        """)
                .param("userId", userId)
                .param("projectId", projectId)
                .param("fileName", fileName)
                .query(Boolean.class)
                .single();
    }

    /** Locked, for an attach in the same transaction. */
    public Optional<DocumentEntity> findForUpdate(UUID userId, UUID id) {
        return jdbc.sql("SELECT * FROM documents WHERE id = :id AND user_id = :userId FOR UPDATE")
                .param("id", id)
                .param("userId", userId)
                .query(DocumentEntity.class)
                .optional();
    }

    public void attach(UUID id, UUID conversationId, boolean temporary) {
        jdbc.sql("UPDATE documents SET conversation_id = :conversationId, in_temporary = :temporary, updated_at = now() WHERE id = :id")
                .param("conversationId", conversationId)
                .param("temporary", temporary)
                .param("id", id)
                .update();
    }

    /** Returns the storage keys of the originals. */
    public List<String> deleteOfConversation(UUID userId, UUID conversationId) {
        return jdbc.sql("DELETE FROM documents WHERE user_id = :userId AND conversation_id = :conversationId RETURNING storage_key")
                .param("userId", userId)
                .param("conversationId", conversationId)
                .query(String.class)
                .list();
    }

    /** Files uploaded for a chat and never sent. Returns the storage keys of the originals. */
    public List<String> deleteUnsentBefore(java.time.Instant time) {
        return jdbc.sql("""
                        DELETE FROM documents WHERE for_chat AND conversation_id IS NULL AND created_at < :time RETURNING storage_key
                        """)
                .param("time", time.atOffset(java.time.ZoneOffset.UTC))
                .query(String.class)
                .list();
    }

    public boolean hasReady(UUID userId, Scope scope) {
        return jdbc.sql("SELECT EXISTS (SELECT FROM documents d WHERE d.user_id = :userId AND " + PassageQuery.IN_SCOPE + ")")
                .param("userId", userId)
                .param("allProjects", scope.allProjects())
                .param("projectId", scope.projectId())
                .param("conversationId", scope.conversationId())
                .param("only", null)
                .query(Boolean.class)
                .single();
    }

    public Optional<DocumentEntity> find(UUID userId, UUID id) {
        return jdbc.sql("SELECT * FROM documents WHERE id = :id AND user_id = :userId")
                .param("id", id)
                .param("userId", userId)
                .query(DocumentEntity.class)
                .optional();
    }

    public DocumentEntity insert(
            UUID id, UUID userId, String fileName, String mimeType, long sizeBytes, String storageKey, boolean forChat, UUID projectId) {
        return jdbc.sql("""
                        INSERT INTO documents (id, user_id, file_name, mime_type, size_bytes, storage_key, for_chat, project_id)
                        VALUES (:id, :userId, :fileName, :mimeType, :sizeBytes, :storageKey, :forChat, :projectId)
                        RETURNING *
                        """)
                .param("forChat", forChat)
                .param("projectId", projectId)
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
