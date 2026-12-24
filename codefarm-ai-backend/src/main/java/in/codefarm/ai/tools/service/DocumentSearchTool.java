package in.codefarm.ai.tools.service;

import in.codefarm.ai.context.Source;
import in.codefarm.ai.documents.Documents;
import in.codefarm.ai.documents.Passage;
import in.codefarm.ai.documents.Scope;
import in.codefarm.ai.tools.ToolContext;
import in.codefarm.ai.tools.ToolResultItem;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;

/**
 * Searches the files this chat may use, with the model's own words. The passages it finds may be
 * cited like the ones in the prompt, with the numbers after theirs.
 */
@Component
class DocumentSearchTool implements AssistantTool {

    private static final int PASSAGES = 4;

    private static final ToolDefinition DEFINITION = new ToolDefinition(
            "document_search",
            "Searches the user's files for passages. Use it when the question is about their notes or documents "
                    + "and the passages you were given don't answer it. Cite what you use by its number.",
            """
            {"type":"object","additionalProperties":false,"required":["query"],
             "properties":{"query":{"type":"string","minLength":2,"maxLength":500,"description":"What to look for, in a few words"}}}""",
            null, Duration.ofSeconds(30), 6000);

    private final Documents documents;

    DocumentSearchTool(Documents documents) {
        this.documents = documents;
    }

    @Override
    public ToolDefinition definition() {
        return DEFINITION;
    }

    @Override
    public ToolResult execute(JsonNode arguments, ToolContext context) {
        Scope scope = Scope.chat(context.conversationId(), context.projectId());
        if (!documents.hasReadyFiles(context.userId(), scope)) {
            return ToolResult.text("This chat can't use any files yet, so there is nothing to search.", "No files");
        }
        List<Passage> found = documents.retrieve(context.userId(), arguments.get("query").asString(), scope, null, PASSAGES);
        List<Source> sources = new ArrayList<>();
        for (Passage p : found) {
            sources.add(Source.of(context.nextMarker() + sources.size(), p));
        }
        List<ToolResultItem> items = sources.stream().map(s -> new ToolResultItem(s.fileName(), null, s.documentId(), s.locator())).toList();
        String summary = found.size() == 1 ? "1 passage" : found.size() + " passages";
        return new ToolResult(sources.isEmpty() ? "Nothing found." : Source.block(sources).strip(), summary, items, sources);
    }
}
