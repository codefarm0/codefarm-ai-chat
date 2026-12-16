package in.codefarm.ai.conversation.dto;

import tools.jackson.databind.JsonNode;

/** @param rating "up", "down", or null to clear it. A JsonNode, so that a missing rating doesn't clear one. */
public record FeedbackRequest(JsonNode rating) {}
