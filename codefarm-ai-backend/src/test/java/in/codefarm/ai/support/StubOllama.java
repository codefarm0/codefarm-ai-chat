package in.codefarm.ai.support;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.Executors;
import java.util.concurrent.LinkedBlockingQueue;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Speaks Ollama's HTTP protocol without a model, so that tests cover the real adapter but need no Ollama. */
public class StubOllama implements AutoCloseable {

    /** Writes one answer. Throws {@code IOException} once the client has closed the connection. */
    public interface Script {
        void play(JsonNode request, Reply reply) throws IOException, InterruptedException;
    }

    private static final JsonMapper JSON = new JsonMapper();

    private final HttpServer server;
    public final List<JsonNode> requests = new CopyOnWriteArrayList<>();
    /** Gets an entry for each answer whose client left before the end. */
    public final BlockingQueue<String> abandoned = new LinkedBlockingQueue<>();
    private volatile Script script;
    public volatile boolean embeddingModelMissing;

    public StubOllama(Script script) {
        this.script = script;
        try {
            server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
        server.setExecutor(Executors.newVirtualThreadPerTaskExecutor());
        server.createContext("/api/version", exchange -> send(exchange, 200, "{\"version\":\"0.0.0-stub\"}"));
        server.createContext("/api/tags", exchange -> send(exchange, 200, """
                {"models":[{"name":"qwen2.5:7b"},{"name":"deepseek-r1:latest"},{"name":"mistral:latest"}]}"""));
        server.createContext("/api/chat", this::chat);
        server.createContext("/api/embed", this::embed);
        server.start();
    }

    public URI url() {
        return URI.create("http://127.0.0.1:" + server.getAddress().getPort());
    }

    public void script(Script script) {
        this.script = script;
    }

    private void chat(HttpExchange exchange) throws IOException {
        JsonNode request = JSON.readTree(exchange.getRequestBody());
        requests.add(request);
        try (exchange) {
            script.play(request, new Reply(exchange));
        } catch (IOException e) {
            abandoned.add(request.path("model").asString());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    private void embed(HttpExchange exchange) throws IOException {
        JsonNode request = JSON.readTree(exchange.getRequestBody());
        requests.add(request);
        if (embeddingModelMissing) {
            send(exchange, 404, "{\"error\":\"model not found\"}");
            return;
        }
        List<String> texts = request.get("input").valueStream().map(JsonNode::asString).toList();
        send(exchange, 200, JSON.writeValueAsString(Map.of("embeddings", FakeEmbeddings.of(texts))));
    }

    private static void send(HttpExchange exchange, int status, String json) throws IOException {
        byte[] body = json.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().add("Content-Type", "application/json");
        exchange.sendResponseHeaders(status, body.length);
        exchange.getResponseBody().write(body);
        exchange.close();
    }

    public static class Reply {

        private final HttpExchange exchange;
        private boolean open;

        Reply(HttpExchange exchange) {
            this.exchange = exchange;
        }

        public void error(int status, String message) throws IOException {
            send(exchange, status, JSON.writeValueAsString(Map.of("error", message)));
        }

        public void think(String text) throws IOException {
            line(Map.of("message", Map.of("role", "assistant", "content", "", "thinking", text), "done", false));
        }

        public void say(String text) throws IOException {
            line(Map.of("message", Map.of("role", "assistant", "content", text), "done", false));
        }

        public void sayWords(String text, Duration pause) throws IOException, InterruptedException {
            for (String word : text.split("(?<=\\s)(?=\\S)")) {
                Thread.sleep(pause);
                say(word);
            }
        }

        /** Ollama's way: the whole call in one line, with the arguments as an object and no id. */
        public void callTool(String name, Map<String, Object> arguments) throws IOException {
            line(Map.of("message", Map.of("role", "assistant", "content", "",
                    "tool_calls", List.of(Map.of("function", Map.of("name", name, "arguments", arguments)))), "done", false));
        }

        public void done(String reason, int promptTokens, int completionTokens) throws IOException {
            line(Map.of("message", Map.of("role", "assistant", "content", ""), "done", true, "done_reason", reason,
                    "prompt_eval_count", promptTokens, "eval_count", completionTokens));
        }

        private void line(Map<String, Object> values) throws IOException {
            if (!open) {
                exchange.getResponseHeaders().add("Content-Type", "application/x-ndjson");
                exchange.sendResponseHeaders(200, 0);
                open = true;
            }
            var all = new HashMap<>(values);
            all.put("model", "stub");
            all.put("created_at", "2026-12-15T12:16:04.284158Z");
            exchange.getResponseBody().write((JSON.writeValueAsString(all) + "\n").getBytes(StandardCharsets.UTF_8));
            exchange.getResponseBody().flush();
        }
    }

    @Override
    public void close() {
        server.stop(0);
    }
}
