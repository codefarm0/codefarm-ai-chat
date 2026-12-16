package in.codefarm.ai.settings.dto;

import java.time.Instant;

public record SettingsResponse(String customInstructions, String defaultModelId, boolean memoryEnabled, Instant updatedAt) {}
