package in.codefarm.ai.tools.service;

import java.time.Duration;
import java.util.List;
import java.util.Map;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * The MCP servers this application may use: only these. Nothing is added from the web app or by a
 * model. Each runs as a program on this machine (command) or is reached over HTTP (url).
 *
 * <pre>
 * codefarm.mcp.servers.time.command: uvx
 * codefarm.mcp.servers.time.args: mcp-server-time
 * codefarm.mcp.servers.time.run-without-asking: get_current_time
 * </pre>
 */
@ConfigurationProperties("codefarm.mcp")
record McpProperties(@DefaultValue Map<String, Server> servers) {

    /**
     * @param tools the server's tools that may be offered; empty for all of them
     * @param runWithoutAsking tools that only read, and may run without the user's approval. Every
     *     other tool asks first.
     */
    record Server(
            String command,
            @DefaultValue List<String> args,
            @DefaultValue Map<String, String> env,
            String url,
            @DefaultValue List<String> tools,
            @DefaultValue List<String> runWithoutAsking,
            @DefaultValue("30s") Duration timeout,
            @DefaultValue("6000") int maxResultChars) {}
}
