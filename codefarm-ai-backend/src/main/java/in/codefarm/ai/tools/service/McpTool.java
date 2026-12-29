package in.codefarm.ai.tools.service;

import in.codefarm.ai.tools.ToolContext;
import io.modelcontextprotocol.client.McpSyncClient;
import io.modelcontextprotocol.spec.McpSchema;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * A tool of an MCP server, as one of ours: the same checks, approval, time limit and audit. Its
 * name says where it comes from, and its output is treated as text from outside.
 */
final class McpTool implements AssistantTool {

    private static final JsonMapper JSON = new JsonMapper();

    private final String server;
    private final McpSchema.Tool tool;
    private final McpSyncClient client;
    private final ToolDefinition definition;

    McpTool(String server, McpSchema.Tool tool, McpSyncClient client, McpProperties.Server config) {
        this.server = server;
        this.tool = tool;
        this.client = client;
        String description = (tool.description() == null || tool.description().isBlank() ? tool.name() : tool.description().strip());
        boolean asks = !config.runWithoutAsking().contains(tool.name());
        this.definition = new ToolDefinition(nameOf(server, tool.name()),
                "From the MCP server \"" + server + "\": " + cut(description, 600),
                schema(tool.inputSchema()),
                asks ? "Runs \"" + tool.name() + "\" on the MCP server \"" + server + "\"" : null,
                config.timeout(), config.maxResultChars());
    }

    /** server__tool, with only the characters every model accepts in a function name. */
    static String nameOf(String server, String tool) {
        String name = (server + "__" + tool).replaceAll("[^A-Za-z0-9_-]", "_");
        return name.length() <= 64 ? name : name.substring(0, 64);
    }

    String server() {
        return server;
    }

    String title() {
        return tool.title() != null && !tool.title().isBlank() ? tool.title() : tool.name();
    }

    @Override
    public ToolDefinition definition() {
        return definition;
    }

    @Override
    public boolean bringsOutsideText() {
        return true;
    }

    @Override
    @SuppressWarnings("unchecked")
    public ToolResult execute(JsonNode arguments, ToolContext context) {
        Map<String, Object> args = JSON.convertValue(arguments, Map.class);
        McpSchema.CallToolResult result;
        try {
            result = client.callTool(new McpSchema.CallToolRequest(tool.name(), args));
        } catch (RuntimeException e) {
            if (Thread.currentThread().isInterrupted()) {
                throw e;
            }
            throw new ToolFailure("The MCP server \"" + server + "\" didn't answer: " + cut(String.valueOf(e.getMessage()), 200));
        }
        String text = text(result.content());
        if (Boolean.TRUE.equals(result.isError())) {
            throw new ToolFailure(cut(text.isBlank() ? "The MCP tool reported an error." : text, 300));
        }
        String forModel = "<tool_output server=\"%s\" tool=\"%s\">\n%s\n</tool_output>".formatted(server, tool.name(),
                text.replaceAll("(?i)<(/?)(tool_output)\\b", "<$1_$2"));
        String firstLine = text.strip().lines().findFirst().orElse("");
        return ToolResult.text(forModel, firstLine.isEmpty() ? "No output" : cut(firstLine, 80));
    }

    private static String text(List<McpSchema.Content> content) {
        return content == null ? "" : content.stream().map(c -> switch (c) {
            case McpSchema.TextContent t -> t.text();
            case McpSchema.ImageContent i -> "[An image, not shown]";
            default -> "[" + c.type() + " content, not shown]";
        }).collect(Collectors.joining("\n"));
    }

    private static String schema(Map<String, Object> inputSchema) {
        Map<String, Object> schema = inputSchema == null || inputSchema.isEmpty() ? Map.of("type", "object") : inputSchema;
        return JSON.writeValueAsString(schema);
    }

    private static String cut(String text, int max) {
        return text.length() <= max ? text : text.substring(0, max - 1) + "…";
    }
}
