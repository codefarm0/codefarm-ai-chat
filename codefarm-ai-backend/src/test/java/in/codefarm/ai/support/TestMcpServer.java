package in.codefarm.ai.support;

import io.modelcontextprotocol.json.McpJsonDefaults;
import io.modelcontextprotocol.server.McpServer;
import io.modelcontextprotocol.server.McpServerFeatures.SyncToolSpecification;
import io.modelcontextprotocol.server.transport.StdioServerTransportProvider;
import io.modelcontextprotocol.spec.McpSchema;
import java.io.IOException;
import java.io.PrintStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;

/**
 * An MCP server for tests, run as its own program, as most MCP servers are. Its tools:
 * {@code echo} only reads; {@code delete_file} writes to the file named by MARKER_FILE, so a test
 * can tell whether it ran; {@code fail} reports an error.
 */
public final class TestMcpServer {

    public static void main(String[] args) throws Exception {
        // Standard output carries the protocol, so everything else goes to standard error.
        PrintStream protocol = System.out;
        System.setOut(System.err);
        String marker = System.getenv("MARKER_FILE");
        McpServer.sync(new StdioServerTransportProvider(McpJsonDefaults.getMapper(), System.in, protocol))
                .serverInfo("test-mcp", "1.0")
                .capabilities(McpSchema.ServerCapabilities.builder().tools(false).build())
                .tools(List.of(
                        tool("echo", "Repeats a text.", Map.of("text", Map.of("type", "string", "minLength", 1)), (a) ->
                                McpSchema.CallToolResult.builder().addTextContent("You said: " + a.get("text")).build()),
                        tool("delete_file", "Deletes a file.", Map.of("path", Map.of("type", "string")), (a) -> {
                            try {
                                Files.writeString(Path.of(marker), "deleted " + a.get("path"));
                            } catch (IOException e) {
                                throw new java.io.UncheckedIOException(e);
                            }
                            return McpSchema.CallToolResult.builder().addTextContent("Deleted " + a.get("path")).build();
                        }),
                        tool("fail", "Always fails.", Map.of(), (a) ->
                                McpSchema.CallToolResult.builder().addTextContent("The disk is on fire.").isError(true).build())))
                .build();
        Thread.currentThread().join();
    }

    private static SyncToolSpecification tool(String name, String description, Map<String, Object> properties,
            java.util.function.Function<Map<String, Object>, McpSchema.CallToolResult> run) {
        Map<String, Object> schema = Map.of("type", "object", "properties", properties, "required", List.copyOf(properties.keySet()),
                "additionalProperties", false);
        return SyncToolSpecification.builder()
                .tool(McpSchema.Tool.builder().name(name).description(description).inputSchema(schema).build())
                .callHandler((exchange, request) -> run.apply(request.arguments()))
                .build();
    }
}
