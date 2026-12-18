package in.codefarm.ai.documents.repository;

import in.codefarm.ai.documents.Passage;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/**
 * Finds passages in two ways and joins the two lists. Meaning finds "keep members after a restart"
 * for a text on static membership, and words find exact names such as {@code group.instance.id}.
 */
@Repository
public class PassageQuery {

    /** How many each search returns before the lists are joined. */
    private static final int CANDIDATES = 30;

    private final JdbcClient jdbc;

    public PassageQuery(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    /**
     * Reciprocal rank fusion: a passage gets 1 / (60 + rank) from each list. It needs no common scale
     * for distances and word scores, and passages in both lists come first.
     *
     * @param embedding of the question, or null to search by words only
     */
    @Transactional
    public List<Passage> search(UUID userId, String question, float[] embedding, String model, int limit) {
        // The index returns the nearest passages of all users, and filters afterwards. Without this it
        // would stop there, and could leave one with few passages or none.
        jdbc.sql("SET LOCAL hnsw.iterative_scan = 'relaxed_order'").update();
        return jdbc.sql("""
                        WITH by_meaning AS MATERIALIZED (
                            SELECT c.id, e.embedding <=> CAST(:embedding AS vector) AS distance
                            FROM chunk_embeddings_768 e
                            JOIN document_chunks c ON c.id = e.chunk_id
                            JOIN documents d ON d.id = c.document_id
                            WHERE c.user_id = :userId AND d.status = 'READY' AND e.model = :model
                              AND CAST(:embedding AS vector) IS NOT NULL
                            ORDER BY e.embedding <=> CAST(:embedding AS vector)
                            LIMIT :candidates
                        ), words AS (
                            SELECT lexeme FROM unnest(to_tsvector('english', search_words(:question)))
                        ), hits AS MATERIALIZED (
                            -- Any of the words, because a question rarely shares all of them with its answer.
                            SELECT c.id, w.lexeme
                            FROM words w
                            JOIN document_chunks c ON c.search_vector @@ CAST(quote_literal(w.lexeme) AS tsquery)
                            JOIN documents d ON d.id = c.document_id
                            WHERE c.user_id = :userId AND d.status = 'READY'
                        ), weights AS (
                            -- Postgres ranks "chat" like "Netty". The rarer a word is in these files, the more it tells.
                            SELECT lexeme, ln(1 + (SELECT count(*) FROM document_chunks WHERE user_id = :userId) / CAST(count(*) AS float8)) AS weight
                            FROM hits GROUP BY lexeme
                        ), by_words AS (
                            SELECT h.id, sum(w.weight) AS rank
                            FROM hits h JOIN weights w USING (lexeme)
                            GROUP BY h.id
                            ORDER BY rank DESC, h.id
                            LIMIT :candidates
                        ), ranked AS (
                            SELECT coalesce(m.id, w.id) AS id, 1 - m.distance AS similarity, m.place AS meaning_rank, w.place AS word_rank,
                                   coalesce(1.0 / (60 + m.place), 0) + coalesce(1.0 / (60 + w.place), 0) AS score
                            FROM (SELECT id, distance, row_number() OVER (ORDER BY distance, id) AS place FROM by_meaning) m
                            FULL JOIN (SELECT id, row_number() OVER (ORDER BY rank DESC, id) AS place FROM by_words) w ON w.id = m.id
                        )
                        SELECT c.document_id, d.file_name, c.chunk_index, c.page, c.heading, c.content AS text,
                               r.score, r.similarity, r.meaning_rank, r.word_rank
                        FROM ranked r
                        JOIN document_chunks c ON c.id = r.id
                        JOIN documents d ON d.id = c.document_id
                        ORDER BY r.score DESC, c.id
                        LIMIT :limit
                        """)
                .param("embedding", embedding == null ? null : Arrays.toString(embedding))
                .param("model", model)
                .param("userId", userId)
                .param("question", question)
                .param("candidates", CANDIDATES)
                .param("limit", limit)
                .query(Passage.class)
                .list();
    }
}
