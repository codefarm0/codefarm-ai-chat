package in.codefarm.ai.documents.entity;

import java.util.UUID;

public record ChunkEntity(UUID id, String content, String heading) {}
