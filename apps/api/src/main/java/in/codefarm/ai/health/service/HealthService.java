package in.codefarm.ai.health.service;

import in.codefarm.ai.health.dto.ComponentHealth;
import in.codefarm.ai.health.dto.HealthResponse;
import in.codefarm.ai.health.repository.DatabaseInfoRepository;
import in.codefarm.ai.llm.ModelRuntime;
import in.codefarm.ai.llm.RuntimeStatus;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.stereotype.Service;

@Service
public class HealthService {

    private static final Logger log = LoggerFactory.getLogger(HealthService.class);

    private final DatabaseInfoRepository database;
    private final ModelRuntime runtime;

    public HealthService(DatabaseInfoRepository database, ModelRuntime runtime) {
        this.database = database;
        this.runtime = runtime;
    }

    public HealthResponse check() {
        RuntimeStatus ollama = runtime.status();
        return HealthResponse.of(
                checkDatabase(),
                ollama.up() ? ComponentHealth.up(ollama.detail()) : ComponentHealth.down(ollama.detail()));
    }

    private ComponentHealth checkDatabase() {
        try {
            return ComponentHealth.up(database.describe());
        } catch (DataAccessException e) {
            // The reason goes to the log only: this endpoint needs no sign-in.
            log.warn("Database check failed: {}", e.getMessage());
            return ComponentHealth.down("The database is not answering");
        }
    }
}
