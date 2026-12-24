package in.codefarm.ai.tools;

import java.util.UUID;

/** One thing a search tool found, for display. */
public record ToolResultItem(String title, String url, UUID documentId, String locator) {}
