package in.codefarm.ai.llm.ollama;

import in.codefarm.ai.llm.ModelRuntime;
import in.codefarm.ai.llm.RuntimeStatus;
import org.springframework.boot.health.contributor.Health;
import org.springframework.boot.health.contributor.HealthIndicator;
import org.springframework.stereotype.Component;

/** Adds "ollama" to /actuator/health. */
@Component
class OllamaHealthIndicator implements HealthIndicator {

    private final ModelRuntime runtime;

    OllamaHealthIndicator(ModelRuntime runtime) {
        this.runtime = runtime;
    }

    @Override
    public Health health() {
        RuntimeStatus status = runtime.status();
        return (status.up() ? Health.up() : Health.down()).withDetail("detail", status.detail()).build();
    }
}
