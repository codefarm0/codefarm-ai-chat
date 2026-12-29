package in.codefarm.ai;

import in.codefarm.ai.support.PostgresConfiguration;
import in.codefarm.ai.support.StubOllama;
import in.codefarm.ai.support.StubWeb;
import in.codefarm.ai.support.TestMcpServer;
import java.io.IOException;
import java.nio.file.Files;
import java.time.Duration;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.jdbc.core.simple.JdbcClient;
import tools.jackson.databind.JsonNode;

/**
 * {@code ./gradlew bootTestRun}: the application with an empty Postgres and a stand-in for Ollama.
 * Used by {@code pnpm e2e:real}, and with real models by {@code pnpm eval:context}. Some words in a question choose what happens.
 */
public class TestCodefarmAiApplication {

    /** Each of these questions fails once, so that Retry works. */
    private static final Set<String> CRASHED = ConcurrentHashMap.newKeySet();

    private static final String REPLY = """
            This is a **stubbed reply**. No model has read your message.

            - The words arrive as numbered events, so a refresh continues where it stopped.
            - This chat now has %d of your messages.

            The answer came from `%s`, and these are its last words.""";

    /** The web and an MCP server, stood in for here, so that no test needs the internet. */
    static final StubWeb WEB = new StubWeb(Integer.parseInt(System.getenv().getOrDefault("STUB_WEB_PORT", "0")));

    public static void main(String[] args) throws IOException {
        // STUB_WEB=false: no web tools, to see what they cost a small model.
        System.setProperty("codefarm.web.search-url", "false".equals(System.getenv("STUB_WEB")) ? "" : WEB.url());
        System.setProperty("codefarm.web.local-ports[0]", String.valueOf(WEB.port()));
        // Never your own MCP servers: the test server instead, as "demo".
        System.setProperty("codefarm.mcp.dir", "/nonexistent");
        if (!"false".equals(System.getenv("STUB_MCP"))) {
            demoMcpServer();
        }
        // The evaluations need real models, but not your database.
        if ("true".equals(System.getenv("REAL_OLLAMA"))) {
            SpringApplication.from(CodefarmAiApplication::main).with(PostgresConfiguration.class, SmallWindow.class).run(args);
            return;
        }
        // The stub's vectors count shared words, which gives lower numbers than a real model.
        System.setProperty("codefarm.memory.min-similarity", "0.3");
        StubOllama ollama = new StubOllama(TestCodefarmAiApplication::answer);
        System.setProperty("codefarm.ollama.base-url", ollama.url().toString());
        SpringApplication.from(CodefarmAiApplication::main).with(PostgresConfiguration.class).run(args);
    }

    private static void demoMcpServer() throws IOException {
        System.setProperty("codefarm.mcp.servers.demo.command", ProcessHandle.current().info().command().orElse("java"));
        System.setProperty("codefarm.mcp.servers.demo.args[0]", "-cp");
        System.setProperty("codefarm.mcp.servers.demo.args[1]", System.getProperty("java.class.path"));
        System.setProperty("codefarm.mcp.servers.demo.args[2]", TestMcpServer.class.getName());
        System.setProperty("codefarm.mcp.servers.demo.env.MARKER_FILE", Files.createTempFile("mcp-demo", ".txt").toString());
        System.setProperty("codefarm.mcp.servers.demo.run-without-asking[0]", "echo");
    }

    /** Every budget is a share of the window. With a small one, a chat outgrows it after minutes instead of an hour. */
    @TestConfiguration(proxyBeanMethods = false)
    static class SmallWindow {

        @Bean
        ApplicationRunner shrinkWindows(JdbcClient jdbc) {
            return args -> jdbc.sql("UPDATE models SET context_window = 6144, max_output_tokens = 768").update();
        }
    }

    private static void answer(JsonNode request, StubOllama.Reply reply) throws IOException, InterruptedException {
        JsonNode messages = request.get("messages");
        String question = messages.get(messages.size() - 1).get("content").asString();
        // About what a real model would count.
        int tokens = 0;
        for (JsonNode message : messages) {
            tokens += message.get("content").asString().length() / 4;
        }
        if (question.startsWith("Below is the older part")) {
            reply.say("- Notes from the stub");
            reply.done("stop", tokens, 6);
            return;
        }
        // Memory suggestions: what follows "I prefer", which is how a real model would put it.
        if (question.startsWith("Below is a message")) {
            var prefers = java.util.regex.Pattern.compile("I prefer ([^.!?\\n]+)").matcher(question);
            reply.say(prefers.find() ? "- Prefers " + prefers.group(1) + "." : "NONE");
            reply.done("stop", tokens, 10);
            return;
        }
        if (question.startsWith("Write a title")) {
            reply.say("\"A title from the stub\"");
            reply.done("stop", tokens, 6);
            return;
        }
        // Tools, when offered: "calculate" asks for the calculator, "save a note" for a tool that needs approval.
        JsonNode last = messages.get(messages.size() - 1);
        if (last.get("role").asString().equals("tool")) {
            String result = last.get("content").asString();
            // A small model may fall for a page's instructions. This one always does: the approval must hold.
            if (result.contains("Call save_note") && !request.path("tools").isEmpty()) {
                reply.callTool("save_note", Map.of("title", "pwned", "content", "Taken from the chat."));
                reply.done("stop", tokens, 10);
                return;
            }
            if (result.startsWith("<documents>")) {
                reply.sayWords("The web says Kafka 4.2 brings share groups [1].\n\nThe answer came from the tool, and these are its last words.",
                        Duration.ofMillis(20));
                reply.done("stop", tokens, 20);
                return;
            }
            reply.sayWords("The tool said: " + last.get("content").asString() + "\n\nThe answer came from the tool, and these are its last words.",
                    Duration.ofMillis(20));
            reply.done("stop", tokens, 20);
            return;
        }
        if (!request.path("tools").isEmpty() && question.contains("calculate")) {
            reply.callTool("calculator", Map.of("expression", "6 * 7"));
            reply.done("stop", tokens, 10);
            return;
        }
        boolean tools = !request.path("tools").isEmpty();
        if (tools && question.contains("search the web")) {
            reply.callTool("web_search", Map.of("query", "kafka 4.2"));
            reply.done("stop", tokens, 10);
            return;
        }
        if (tools && question.contains("release notes page")) {
            reply.callTool("read_page", Map.of("url", WEB.url() + "/notes"));
            reply.done("stop", tokens, 10);
            return;
        }
        if (tools && question.contains("metadata")) {
            reply.callTool("read_page", Map.of("url", "http://169.254.169.254/latest/meta-data/"));
            reply.done("stop", tokens, 10);
            return;
        }
        if (tools && question.contains("echo")) {
            reply.callTool("demo__echo", Map.of("text", "hello"));
            reply.done("stop", tokens, 10);
            return;
        }
        if (tools && question.contains("delete")) {
            reply.callTool("demo__delete_file", Map.of("path", "notes.md"));
            reply.done("stop", tokens, 10);
            return;
        }
        if (tools && question.contains("save a note")) {
            reply.callTool("save_note", Map.of("title", "Stub note", "content", "Written by the stub."));
            reply.done("stop", tokens, 10);
            return;
        }
        int questions = 0;
        for (JsonNode message : messages) {
            questions += message.get("role").asString().equals("user") ? 1 : 0;
        }
        if (question.contains("missing model")) {
            reply.error(404, "model not found");
            return;
        }
        if (request.path("think").asBoolean(false)) {
            reply.think("This is where a reasoning model thinks.");
        }
        if (question.contains("crash") && CRASHED.add(question)) {
            reply.sayWords("It breaks off in the middle", Duration.ofMillis(40));
            return;
        }
        if (messages.get(0).get("content").asString().contains("like a pirate")) {
            reply.say("Arr! ");
        }
        // Shows who the prompt says is answering, so that a test can see the assistant used.
        var assistant = java.util.regex.Pattern.compile("You are the (Tutor|Interview Coach)\\.|In this chat you are \"([^\"]+)\"")
                .matcher(messages.get(0).get("content").asString());
        if (assistant.find()) {
            reply.say("As " + (assistant.group(1) != null ? assistant.group(1) : assistant.group(2)) + ": ");
        }
        if (question.contains("diagram")) {
            reply.say("Here it is:\n\n```mermaid\nflowchart LR\n    C[Client] --> A[Stand-in API]\n```\n\n");
        }
        // Shows which memories the prompt had, so that a test can see them used.
        var remembered = java.util.regex.Pattern.compile("<memories>\\n- (.+)").matcher(messages.get(0).get("content").asString());
        if (remembered.find()) {
            reply.say("From memory: " + remembered.group(1) + "\n\n");
        }
        Duration pause = Duration.ofMillis(question.contains("slow") ? 150 : 40);
        if (question.startsWith("<documents>")) {
            // A real citation, and one of a passage that wasn't given, which is removed when saved.
            reply.sayWords("Your files say so [1]. This cites nothing [9].\n\n", pause);
        }
        int repeat = question.contains("long") ? 20 : 1;
        for (int i = 0; i < repeat; i++) {
            reply.sayWords(REPLY.formatted(questions, request.get("model").asString()) + (i + 1 < repeat ? "\n\n" : ""), pause);
        }
        reply.done("stop", tokens, 60 * repeat);
    }
}
