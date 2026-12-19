package in.codefarm.ai.documents;

import java.util.UUID;

public record AttachedFile(UUID documentId, String fileName, String mimeType, long sizeBytes) {}
