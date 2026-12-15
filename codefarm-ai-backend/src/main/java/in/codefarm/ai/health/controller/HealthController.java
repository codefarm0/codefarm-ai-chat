package in.codefarm.ai.health.controller;

import in.codefarm.ai.health.dto.HealthResponse;
import in.codefarm.ai.health.service.HealthService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/health")
class HealthController {

    private final HealthService healthService;

    HealthController(HealthService healthService) {
        this.healthService = healthService;
    }

    /** Always 200: the body says what is down, and the web app shows it. */
    @GetMapping
    HealthResponse getHealth() {
        return healthService.check();
    }
}
