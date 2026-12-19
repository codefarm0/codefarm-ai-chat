package in.codefarm.ai.projects.dto;

import java.time.Instant;
import java.util.UUID;

public record ProjectResponse(UUID id, String name, String instructions, Instant createdAt, Instant updatedAt) {}
