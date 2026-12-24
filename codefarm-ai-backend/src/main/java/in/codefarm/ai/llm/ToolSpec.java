package in.codefarm.ai.llm;

/**
 * A tool as the model sees it.
 *
 * @param inputSchema a JSON schema for the arguments, as text
 */
public record ToolSpec(String name, String description, String inputSchema) {}
