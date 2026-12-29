package in.codefarm.ai.tools.service;

import in.codefarm.ai.context.Source;
import in.codefarm.ai.tools.ToolContext;
import in.codefarm.ai.tools.ToolResultItem;
import java.net.URI;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.io.IOException;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import org.springframework.stereotype.Component;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * Searches the web through SearXNG, which runs on this machine and asks the search engines for
 * us. Each result's snippet can be cited; read_page reads one in full.
 */
@Component
class WebSearchTool implements AssistantTool {

    private static final ToolDefinition DEFINITION = new ToolDefinition(
            "web_search",
            "Searches the web. Use it for recent events, current facts, or anything the user's files and your own "
                    + "knowledge can't answer. Cite the results you use by their numbers.",
            """
            {"type":"object","additionalProperties":false,"required":["query"],
             "properties":{"query":{"type":"string","minLength":2,"maxLength":300,"description":"What to search for, as you would type it into a search engine"}}}""",
            null, Duration.ofSeconds(15), 5000);

    private static final JsonMapper JSON = new JsonMapper();

    private final WebProperties properties;
    /** SearXNG is ours and on this machine: the page reader's address checks don't apply to it. */
    private final HttpClient searxng = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build();

    WebSearchTool(WebProperties properties) {
        this.properties = properties;
    }

    @Override
    public ToolDefinition definition() {
        return DEFINITION;
    }

    @Override
    public boolean available() {
        return properties.enabled();
    }

    @Override
    public boolean bringsOutsideText() {
        return true;
    }

    @Override
    public ToolResult execute(JsonNode arguments, ToolContext context) throws InterruptedException {
        String query = arguments.get("query").asString().strip();
        URI uri = URI.create(properties.searchUrl().replaceAll("/+$", "") + "/search?format=json&safesearch=1&q="
                + URLEncoder.encode(query, StandardCharsets.UTF_8));
        JsonNode answer;
        try {
            HttpResponse<String> response = searxng.send(
                    HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(12)).header("Accept", "application/json").build(),
                    HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() != 200) {
                throw new ToolFailure("The search engine answered with status " + response.statusCode() + ".");
            }
            answer = JSON.readTree(response.body());
        } catch (IOException e) {
            throw new ToolFailure("The search engine isn't reachable. Is SearXNG running (pnpm infra:up)?");
        } catch (JacksonException e) {
            throw new ToolFailure("The search engine's answer couldn't be read. Is JSON turned on in its settings?");
        }
        List<Source> sources = new ArrayList<>();
        for (JsonNode r : answer == null ? List.<JsonNode>of() : answer.path("results").valueStream().toList()) {
            String url = r.path("url").asString("");
            String title = r.path("title").asString("").strip();
            if (sources.size() == properties.searchResults() || !isWeb(url) || title.isEmpty()
                    || sources.stream().anyMatch(s -> s.url().equals(url))) {
                continue;
            }
            String snippet = r.path("content").asString("").strip();
            sources.add(Source.web(context.nextMarker() + sources.size(), title, url, snippet.isEmpty() ? title : snippet));
        }
        if (sources.isEmpty()) {
            return ToolResult.text("No results. Try other words, or answer without the web.", "No results");
        }
        List<ToolResultItem> items = sources.stream().map(s -> new ToolResultItem(s.title(), s.url(), null, null)).toList();
        String summary = sources.size() == 1 ? "1 result" : sources.size() + " results";
        return new ToolResult(Source.block(sources).strip() + "\nThese are snippets. Use read_page to read one in full.", summary, items, sources);
    }

    private static boolean isWeb(String url) {
        try {
            String scheme = URI.create(url).getScheme();
            return "https".equalsIgnoreCase(scheme) || "http".equalsIgnoreCase(scheme);
        } catch (IllegalArgumentException e) {
            return false;
        }
    }
}
