package in.codefarm.ai.context.entity;

import java.util.UUID;

/** @param throughMessageId the last message it covers */
public record SummaryEntity(UUID throughMessageId, String content) {}
