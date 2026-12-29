package in.codefarm.ai.tools.service;

import io.modelcontextprotocol.client.McpClient;
import io.modelcontextprotocol.client.McpSyncClient;
import io.modelcontextprotocol.client.transport.HttpClientStreamableHttpTransport;
import io.modelcontextprotocol.client.transport.ServerParameters;
import io.modelcontextprotocol.client.transport.StdioClientTransport;
import io.modelcontextprotocol.json.McpJsonDefaults;
import io.modelcontextprotocol.spec.McpClientTransport;
import io.modelcontextprotocol.spec.McpSchema;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.SmartLifecycle;
import org.springframework.stereotype.Component;

/**
 * Connections to the allowed MCP servers. They connect in the background, so a server that is
 * slow or missing doesn't hold up the application; one that fails is tried again a minute later,
 * when tools are next asked for.
 */
@Component
class McpServers implements SmartLifecycle {

    private static final Logger log = LoggerFactory.getLogger(McpServers.class);
    private static final Duration RETRY = Duration.ofMinutes(1);
    private static final java.util.regex.Pattern NAME = java.util.regex.Pattern.compile("[a-z0-9][a-z0-9-]{0,30}");

    private record Connection(McpSyncClient client, List<McpTool> tools) {}

    private final McpProperties properties;
    private final Map<String, Connection> connected = new ConcurrentHashMap<>();
    private final Map<String, Instant> lastTry = new ConcurrentHashMap<>();
    private final Map<String, Boolean> connecting = new ConcurrentHashMap<>();
    private volatile boolean running;

    McpServers(McpProperties properties) {
        this.properties = properties;
        properties.servers().keySet().forEach(name -> {
            if (!NAME.matcher(name).matches()) {
                throw new IllegalStateException("MCP server names are lowercase letters, digits and dashes: " + name);
            }
        });
    }

    /** The tools of the servers that are connected now. */
    List<McpTool> tools() {
        properties.servers().keySet().forEach(this::connectLater);
        List<McpTool> all = new ArrayList<>();
        properties.servers().keySet().stream().sorted().map(connected::get).filter(java.util.Objects::nonNull).forEach(c -> all.addAll(c.tools()));
        return all;
    }

    private void connectLater(String name) {
        if (!running || connected.containsKey(name)) {
            return;
        }
        Instant last = lastTry.get(name);
        if (last != null && last.plus(RETRY).isAfter(Instant.now())) {
            return;
        }
        if (connecting.putIfAbsent(name, true) == null) {
            Thread.ofVirtual().name("mcp-" + name).start(() -> {
                try {
                    connect(name, properties.servers().get(name));
                } finally {
                    lastTry.put(name, Instant.now());
                    connecting.remove(name);
                }
            });
        }
    }

    private void connect(String name, McpProperties.Server config) {
        McpSyncClient client = null;
        try {
            client = McpClient.sync(transport(name, config))
                    .clientInfo(new McpSchema.Implementation("codefarm-ai", "1.0"))
                    .requestTimeout(config.timeout())
                    .initializationTimeout(Duration.ofSeconds(20))
                    .toolsChangeConsumer(tools -> refresh(name))
                    .build();
            client.initialize();
            List<McpTool> tools = list(name, config, client);
            connected.put(name, new Connection(client, tools));
            log.info("MCP server {} connected with {} tools", name, tools.size());
        } catch (RuntimeException e) {
            log.warn("MCP server {} couldn't connect: {}", name, e.getMessage());
            if (client != null) {
                client.close();
            }
        }
    }

    private void refresh(String name) {
        Connection c = connected.get(name);
        if (c != null) {
            connected.put(name, new Connection(c.client(), list(name, properties.servers().get(name), c.client())));
        }
    }

    /** Only the tools the configuration allows. */
    private static List<McpTool> list(String name, McpProperties.Server config, McpSyncClient client) {
        List<McpTool> tools = new ArrayList<>();
        String cursor = null;
        do {
            McpSchema.ListToolsResult page = client.listTools(cursor);
            for (McpSchema.Tool tool : page.tools()) {
                if (config.tools().isEmpty() || config.tools().contains(tool.name())) {
                    tools.add(new McpTool(name, tool, client, config));
                }
            }
            cursor = page.nextCursor();
        } while (cursor != null && tools.size() < 100);
        return List.copyOf(tools);
    }

    private static McpClientTransport transport(String name, McpProperties.Server config) {
        if (config.url() != null && !config.url().isBlank()) {
            return HttpClientStreamableHttpTransport.builder(config.url()).connectTimeout(Duration.ofSeconds(5)).build();
        }
        if (config.command() == null || config.command().isBlank()) {
            throw new IllegalStateException("MCP server " + name + " needs a command or a url");
        }
        ServerParameters parameters = ServerParameters.builder(config.command()).args(config.args()).env(config.env()).build();
        StdioClientTransport transport = new StdioClientTransport(parameters, McpJsonDefaults.getMapper());
        transport.setStdErrorHandler(line -> log.debug("MCP {}: {}", name, line));
        return transport;
    }

    @Override
    public void start() {
        running = true;
        properties.servers().keySet().forEach(this::connectLater);
    }

    @Override
    public void stop() {
        running = false;
        connected.values().forEach(c -> {
            try {
                c.client().closeGracefully();
            } catch (RuntimeException e) {
                c.client().close();
            }
        });
        connected.clear();
    }

    @Override
    public boolean isRunning() {
        return running;
    }
}
