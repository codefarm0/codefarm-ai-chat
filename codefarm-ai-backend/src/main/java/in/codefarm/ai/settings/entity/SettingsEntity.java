package in.codefarm.ai.settings.entity;

import java.time.Instant;

/** @param defaultModelId null for the server's default */
public record SettingsEntity(String customInstructions, String defaultModelId, boolean memoryEnabled, Instant updatedAt) {}
