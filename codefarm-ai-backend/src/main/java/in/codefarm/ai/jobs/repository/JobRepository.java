package in.codefarm.ai.jobs.repository;

import in.codefarm.ai.jobs.entity.JobEntity;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

@Repository
public class JobRepository {

    private static final TypeReference<Map<String, String>> PAYLOAD = new TypeReference<>() {};

    private final JdbcClient jdbc;
    private final JsonMapper json;

    public JobRepository(JdbcClient jdbc, JsonMapper json) {
        this.jdbc = jdbc;
        this.json = json;
    }

    public void insert(String type, Map<String, String> payload, String dedupeKey) {
        jdbc.sql("""
                        INSERT INTO jobs (type, payload, dedupe_key) VALUES (:type, CAST(:payload AS jsonb), :dedupeKey)
                        ON CONFLICT DO NOTHING
                        """)
                .param("type", type)
                .param("payload", json.writeValueAsString(payload))
                .param("dedupeKey", dedupeKey)
                .update();
    }

    /** Jobs whose last attempt ended with a crash. Returns each of them once. */
    public List<JobEntity> failAbandoned(Duration lease) {
        return jdbc.sql("""
                        UPDATE jobs SET status = 'FAILED', locked_at = NULL, last_error = 'The server stopped during the last attempt.'
                        WHERE status = 'RUNNING' AND locked_at < now() - make_interval(secs => :lease) AND attempts >= max_attempts
                        RETURNING *
                        """)
                .param("lease", lease.toSeconds())
                .query(this::toEntity)
                .list();
    }

    /**
     * Takes the next job that is due. {@code SKIP LOCKED} lets several workers ask at once without
     * waiting for each other or getting the same job.
     *
     * @param lease a job that has been running for longer was left behind by a crash, and is due again
     */
    @Transactional
    public Optional<JobEntity> claim(Duration lease) {
        return jdbc.sql("""
                        UPDATE jobs SET status = 'RUNNING', locked_at = now(), attempts = attempts + 1
                        WHERE id = (SELECT id FROM jobs
                                    WHERE (status = 'QUEUED' AND run_after <= now())
                                       OR (status = 'RUNNING' AND locked_at < now() - make_interval(secs => :lease) AND attempts < max_attempts)
                                    ORDER BY run_after
                                    LIMIT 1
                                    FOR UPDATE SKIP LOCKED)
                        RETURNING *
                        """)
                .param("lease", lease.toSeconds())
                .query(this::toEntity)
                .optional();
    }

    public void delete(JobEntity job) {
        jdbc.sql("DELETE FROM jobs" + STILL_OURS)
                .param("id", job.id())
                .param("attempts", job.attempts())
                .update();
    }

    public void retry(JobEntity job, Duration delay, String error) {
        putBack(job, delay, job.attempts(), error);
    }

    /** Back in the queue as if it hadn't been started. */
    public void postpone(JobEntity job, Duration delay) {
        putBack(job, delay, job.attempts() - 1, null);
    }

    private void putBack(JobEntity job, Duration delay, int attemptsUsed, String error) {
        jdbc.sql("""
                        UPDATE jobs SET status = 'QUEUED', locked_at = NULL, attempts = :used, last_error = :error,
                                        run_after = now() + make_interval(secs => :delay)
                        """ + STILL_OURS)
                .param("used", attemptsUsed)
                .param("error", error)
                .param("delay", delay.toSeconds())
                .param("id", job.id())
                .param("attempts", job.attempts())
                .update();
    }

    public void fail(JobEntity job, String error) {
        jdbc.sql("UPDATE jobs SET status = 'FAILED', locked_at = NULL, last_error = :error" + STILL_OURS)
                .param("error", error)
                .param("id", job.id())
                .param("attempts", job.attempts())
                .update();
    }

    /** A worker that was slower than its lease must not touch the job: somebody else has it now. */
    private static final String STILL_OURS = " WHERE id = :id AND status = 'RUNNING' AND attempts = :attempts";

    private JobEntity toEntity(ResultSet rs, int rowNumber) throws SQLException {
        return new JobEntity(
                rs.getObject("id", UUID.class),
                rs.getString("type"),
                json.readValue(rs.getString("payload"), PAYLOAD),
                rs.getInt("attempts"),
                rs.getInt("max_attempts"));
    }
}
