package in.codefarm.ai.tools.service;

import in.codefarm.ai.documents.Documents;
import in.codefarm.ai.tools.ToolContext;
import java.time.Duration;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;

/** The tool that shows approvals: harmless, but it changes something, so it always asks first. */
@Component
class SaveNoteTool implements AssistantTool {

    private static final ToolDefinition DEFINITION = new ToolDefinition(
            "save_note",
            "Saves a short Markdown note in the user's files, for example a checklist or a summary. "
                    + "Only when the user asks to save or note something.",
            """
            {"type":"object","additionalProperties":false,"required":["title","content"],
             "properties":{"title":{"type":"string","minLength":1,"maxLength":80},
                           "content":{"type":"string","minLength":1,"maxLength":4000,"description":"Markdown"}}}""",
            "Adds a note to your files", Duration.ofSeconds(10), 300);

    private final Documents documents;

    SaveNoteTool(Documents documents) {
        this.documents = documents;
    }

    @Override
    public ToolDefinition definition() {
        return DEFINITION;
    }

    @Override
    public ToolResult execute(JsonNode arguments, ToolContext context) {
        String name = documents.saveNote(context.userId(), arguments.get("title").asString(), arguments.get("content").asString());
        return ToolResult.text("Saved as " + name + " in the user's files.", "Saved as " + name);
    }
}
