package in.codefarm.ai.settings.repository;

import in.codefarm.ai.settings.entity.SettingsEntity;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
public class SettingsRepository {

    private final JdbcClient jdbc;

    public SettingsRepository(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    public Optional<SettingsEntity> find(UUID userId) {
        return jdbc.sql("""
                        SELECT custom_instructions, default_model_id, memory_enabled, updated_at
                        FROM user_settings WHERE user_id = :userId
                        """)
                .param("userId", userId)
                .query(SettingsEntity.class)
                .optional();
    }

    public void createIfMissing(UUID userId) {
        jdbc.sql("INSERT INTO user_settings (user_id) VALUES (:userId) ON CONFLICT DO NOTHING").param("userId", userId).update();
    }

    /**
     * In one statement, because each control on the settings page saves on its own and two can arrive together.
     *
     * @param changeModel whether {@code defaultModelId} is meant, because null is a choice too
     */
    public void update(UUID userId, String customInstructions, boolean changeModel, String defaultModelId, Boolean memoryEnabled) {
        jdbc.sql("""
                        UPDATE user_settings
                        SET custom_instructions = coalesce(CAST(:customInstructions AS text), custom_instructions),
                            default_model_id = CASE WHEN :changeModel THEN CAST(:defaultModelId AS text) ELSE default_model_id END,
                            memory_enabled = coalesce(CAST(:memoryEnabled AS boolean), memory_enabled),
                            updated_at = now()
                        WHERE user_id = :userId
                        """)
                .param("userId", userId)
                .param("customInstructions", customInstructions)
                .param("changeModel", changeModel)
                .param("defaultModelId", defaultModelId)
                .param("memoryEnabled", memoryEnabled)
                .update();
    }
}
