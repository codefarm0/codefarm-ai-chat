package in.codefarm.ai.projects.entity;

import java.time.Instant;
import java.util.UUID;

public record ProjectEntity(UUID id, UUID userId, String name, String instructions, Instant createdAt, Instant updatedAt) {}
