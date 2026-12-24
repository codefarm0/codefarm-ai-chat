package in.codefarm.ai.tools.dto;

import tools.jackson.databind.JsonNode;

/** @param arguments replaces the model's arguments; must have the same keys */
public record ApproveToolRequest(JsonNode arguments) {}
