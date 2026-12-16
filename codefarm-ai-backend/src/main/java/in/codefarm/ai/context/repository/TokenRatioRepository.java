package in.codefarm.ai.context.repository;

import java.util.Optional;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
public class TokenRatioRepository {

    private final JdbcClient jdbc;

    public TokenRatioRepository(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    public Optional<Double> find(String modelId) {
        return jdbc.sql("SELECT ratio FROM token_ratios WHERE model_id = :id").param("id", modelId).query(Double.class).optional();
    }

    /**
     * Goes up fast and down slowly, because too low an estimate loses part of the chat, and too high
     * a one only wastes some room.
     */
    public void learn(String modelId, double measured, double start) {
        jdbc.sql("""
                        WITH given AS (SELECT CAST(:measured AS float8) AS measured, CAST(:start AS float8) AS start)
                        INSERT INTO token_ratios AS r (model_id, ratio)
                        SELECT :id, start + (measured - start) * CASE WHEN measured > start THEN 0.5 ELSE 0.05 END FROM given
                        ON CONFLICT (model_id) DO UPDATE
                        SET ratio = (SELECT r.ratio + (measured - r.ratio) * CASE WHEN measured > r.ratio THEN 0.5 ELSE 0.05 END FROM given),
                            updated_at = now()
                        """)
                .param("id", modelId)
                .param("measured", measured)
                .param("start", start)
                .update();
    }
}
