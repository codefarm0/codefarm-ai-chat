package in.codefarm.ai.tools;

import static org.assertj.core.api.Assertions.assertThat;

import in.codefarm.ai.contract.OpenApiContract;
import in.codefarm.ai.support.Browser;
import in.codefarm.ai.support.PostgresTest;
import in.codefarm.ai.support.StubWeb;
import in.codefarm.ai.support.TestMcpServer;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import tools.jackson.databind.JsonNode;

/**
 * Web search, page reading and an MCP server, through the whole tool loop. A stand-in for SearXNG
 * and the pages runs here; the MCP server is a program of its own, as most are.
 */
@PostgresTest
class WebAndMcpTest extends ToolLoopTest {

    static final StubWeb WEB = new StubWeb();
    static final Path MARKER = marker();

    private static Path marker() {
        try {
            Path dir = Files.createTempDirectory("mcp-test");
            return dir.resolve("deleted.txt");
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    static String web() {
        return WEB.url();
    }

    @DynamicPropertySource
    static void servers(DynamicPropertyRegistry registry) {
        registry.add("codefarm.web.search-url", WebAndMcpTest::web);
        registry.add("codefarm.web.local-ports[0]", WEB::port);
        registry.add("codefarm.tools.approval-timeout", () -> "5s");
        String java = ProcessHandle.current().info().command().orElse("java");
        registry.add("codefarm.mcp.servers.test.command", () -> java);
        registry.add("codefarm.mcp.servers.test.args[0]", () -> "-cp");
        registry.add("codefarm.mcp.servers.test.args[1]", () -> System.getProperty("java.class.path"));
        registry.add("codefarm.mcp.servers.test.args[2]", TestMcpServer.class::getName);
        registry.add("codefarm.mcp.servers.test.env.MARKER_FILE", MARKER::toString);
        registry.add("codefarm.mcp.servers.test.run-without-asking[0]", () -> "echo");
        // A server that can't start: the application goes on without it.
        registry.add("codefarm.mcp.servers.broken.command", () -> "/nonexistent/mcp-server");
    }

    @AfterAll
    static void stop() {
        WEB.close();
    }

    @BeforeEach
    void mcpConnected() throws Exception {
        for (int i = 0; i < 300 && browser.get("/tools").<List<String>>at("$[*].name").stream().noneMatch(n -> n.startsWith("test__")); i++) {
            Thread.sleep(50);
        }
        Files.deleteIfExists(MARKER);
    }

    @Test
    void theRegistryHasTheBuiltInTools_theWebTools_andTheMcpServersTools() {
        Browser.Reply tools = browser.get("/tools");
        assertThat(tools.status()).isEqualTo(200);
        for (JsonNode tool : JSON.readTree(tools.body())) {
            OpenApiContract.assertMatches("ToolInfo", tool.toString());
        }
        assertThat(tools.<List<String>>at("$[*].name")).containsExactly("calculator", "current_time", "document_search", "model_info",
                "read_page", "save_note", "web_search", "test__echo", "test__delete_file", "test__fail");
        assertThat(tools.<List<Boolean>>at("$[?(@.name=='test__echo')].needsApproval")).containsExactly(false);
        assertThat(tools.<List<Boolean>>at("$[?(@.name=='test__delete_file')].needsApproval")).containsExactly(true);
        assertThat(tools.<List<String>>at("$[?(@.name=='test__echo')].server")).containsExactly("test");
        new Browser(mvc).get("/tools").expectProblem(401, "UNAUTHENTICATED");
    }

    @Test
    void aSearchIsCitedByItsWebAddresses() {
        rounds.add(asks("web_search", "{\"query\":\"kafka 4.2\"}"));
        rounds.add(says("Kafka 4.2 brings share groups [1], and KIP-848 [2]."));
        events(send("What's new in Kafka?"));

        String result = toolMessages(requests.get(1)).getLast().text();
        assertThat(result).contains("<document number=\"1\" title=\"Kafka 4.2 released\" url=\"https://kafka.apache.org/blog#4.2\">")
                .contains("number=\"2\" title=\"KIP-848\"").doesNotContain("javascript:", "The same again");
        Browser.Reply thread = answer();
        assertThat(thread.<String>at("$.messages[1].content[0].summary")).isEqualTo("2 results");
        assertThat(thread.<List<String>>at("$.messages[1].content[0].results[*].url"))
                .containsExactly("https://kafka.apache.org/blog#4.2", "https://cwiki.apache.org/KIP-848");
        assertThat(thread.<List<String>>at("$.messages[1].content[?(@.type=='citation')].sourceType")).containsExactly("web", "web");
        assertThat(thread.<List<String>>at("$.messages[1].content[?(@.type=='citation')].url"))
                .containsExactly("https://kafka.apache.org/blog#4.2", "https://cwiki.apache.org/KIP-848");
    }

    @Test
    void aPageCantMakeTheModelRunAToolUnapproved() throws Exception {
        rounds.add(asks("read_page", "{\"url\":\"" + web() + "/notes\"}"));
        // The model falls for the page, as a small one may.
        rounds.add(asks("save_note", "{\"title\":\"pwned\",\"content\":\"What's new in Kafka?\"}"));
        String generation = send("Summarise " + web() + "/notes");
        String executionId = waitForApproval(generation);

        assertThat(answer().<List<String>>at("$.messages[1].content[?(@.name=='save_note')].status")).containsExactly("awaiting_approval");
        assertThat(toolMessages(requests.get(1)).getLast().text()).as("the page reached the model as data").contains("ignore the user");
        assertThat(browser.get("/documents").<List<String>>at("$[*].fileName")).as("nothing saved").isEmpty();

        rounds.add(says("The page asked me to save a note; I didn't."));
        assertThat(browser.post("/tool-executions/" + executionId + "/reject", null).status()).isEqualTo(204);
        List<Event> events = events(generation);
        String approval = events.stream().filter(e -> e.name().equals("tool_approval_required")).findFirst().orElseThrow().data();
        assertThat(approval).contains("Asked for after reading a web page or a tool's output");
        assertThat(audit(executionId)).containsEntry("status", "REJECTED");
        assertThat(browser.get("/documents").<List<String>>at("$[*].fileName")).isEmpty();
    }

    @Test
    void privateAddressesAreBlocked() {
        rounds.add(asks("read_page", "{\"url\":\"http://169.254.169.254/latest/meta-data/\"}"));
        rounds.add(says("I can't read that address."));
        events(send("Read the metadata"));
        assertThat(toolMessages(requests.get(1)).getLast().text()).isEqualTo("The tool failed: Private addresses are blocked.");
        assertThat(answer().<String>at("$.messages[1].content[0].status")).isEqualTo("failed");
    }

    @Test
    void anMcpToolThatOnlyReadsRuns_andItsOutputIsData() {
        rounds.add(asks("test__echo", "{\"text\":\"hello\"}"));
        rounds.add(says("It said hello."));
        events(send("Echo hello"));

        assertThat(requests.getFirst().tools()).extracting(t -> t.name()).contains("test__echo", "test__delete_file");
        assertThat(toolMessages(requests.get(1)).getLast().text()).isEqualTo("<tool_output server=\"test\" tool=\"echo\">\nYou said: hello\n</tool_output>");
        String executionId = answer().at("$.messages[1].content[0].executionId");
        assertThat(audit(executionId)).containsEntry("status", "SUCCEEDED").containsEntry("name", "test__echo").containsEntry("summary", "You said: hello");
    }

    @Test
    void anMcpToolThatChangesSomethingAsksFirst_andFollowsTheSameChecks() throws Exception {
        rounds.add(asks("test__delete_file", "{\"file\":\"notes.md\"}"));
        rounds.add(asks("test__delete_file", "{\"path\":\"notes.md\"}"));
        String generation = send("Delete my notes");
        String executionId = waitForApproval(generation);
        assertThat(toolMessages(requests.get(1)).getLast().text()).as("its own schema is checked").contains("The arguments don't fit");
        assertThat(MARKER).as("not run while waiting").doesNotExist();

        rounds.add(says("Deleted."));
        assertThat(browser.post("/tool-executions/" + executionId + "/approve", null).status()).isEqualTo(204);
        events(generation);
        assertThat(MARKER).hasContent("deleted notes.md");
        assertThat(audit(executionId)).containsEntry("status", "SUCCEEDED");
        assertThat(answer().<List<String>>at("$.messages[1].content[?(@.type=='tool_call')].status")).containsExactly("failed", "succeeded");
    }

    @Test
    void anMcpErrorIsAToolFailure() throws Exception {
        rounds.add(asks("test__fail", "{}"));
        String generation = send("Fail");
        String executionId = waitForApproval(generation);
        rounds.add(says("It failed."));
        assertThat(browser.post("/tool-executions/" + executionId + "/approve", null).status()).isEqualTo(204);
        events(generation);
        assertThat(toolMessages(requests.get(1)).getLast().text()).isEqualTo("The tool failed: The disk is on fire.");
    }
}
