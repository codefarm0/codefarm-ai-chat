package in.codefarm.ai.health.repository;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
public class DatabaseInfoRepository {

    private final JdbcClient jdbc;

    public DatabaseInfoRepository(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    /** For example "PostgreSQL 18.1, pgvector 0.8.7". */
    public String describe() {
        return jdbc.sql("""
                        SELECT 'PostgreSQL ' || split_part(current_setting('server_version'), ' ', 1)
                               || ', pgvector ' || extversion
                        FROM pg_extension
                        WHERE extname = 'vector'
                        """)
                .query(String.class)
                .single();
    }
}
