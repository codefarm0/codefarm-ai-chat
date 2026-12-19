package in.codefarm.ai.projects.repository;

import in.codefarm.ai.projects.entity.ProjectEntity;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
public class ProjectRepository {

    private final JdbcClient jdbc;

    public ProjectRepository(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    /** By name, as people look for them. */
    public List<ProjectEntity> findAll(UUID userId) {
        return jdbc.sql("SELECT * FROM projects WHERE user_id = :userId ORDER BY lower(name), id")
                .param("userId", userId)
                .query(ProjectEntity.class)
                .list();
    }

    public Optional<ProjectEntity> find(UUID userId, UUID id) {
        return jdbc.sql("SELECT * FROM projects WHERE id = :id AND user_id = :userId")
                .param("id", id)
                .param("userId", userId)
                .query(ProjectEntity.class)
                .optional();
    }

    public ProjectEntity insert(UUID userId, String name, String instructions) {
        return jdbc.sql("INSERT INTO projects (user_id, name, instructions) VALUES (:userId, :name, :instructions) RETURNING *")
                .param("userId", userId)
                .param("name", name)
                .param("instructions", instructions)
                .query(ProjectEntity.class)
                .single();
    }

    /** A null value stays as it is. Empty if there is no such project. */
    public Optional<ProjectEntity> update(UUID userId, UUID id, String name, String instructions) {
        return jdbc.sql("""
                        UPDATE projects
                        SET name = coalesce(:name, name), instructions = coalesce(:instructions, instructions), updated_at = now()
                        WHERE id = :id AND user_id = :userId
                        RETURNING *
                        """)
                .param("name", name)
                .param("instructions", instructions)
                .param("id", id)
                .param("userId", userId)
                .query(ProjectEntity.class)
                .optional();
    }

    /** Its chats and files stay, without the project (foreign keys with SET NULL). */
    public boolean delete(UUID userId, UUID id) {
        return jdbc.sql("DELETE FROM projects WHERE id = :id AND user_id = :userId")
                .param("id", id)
                .param("userId", userId)
                .update() == 1;
    }
}
