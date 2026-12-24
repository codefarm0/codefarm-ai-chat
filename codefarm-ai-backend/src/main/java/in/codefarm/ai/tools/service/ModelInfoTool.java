package in.codefarm.ai.tools.service;

import in.codefarm.ai.llm.Model;
import in.codefarm.ai.llm.ModelCapability;
import in.codefarm.ai.tools.ToolContext;
import java.time.Duration;
import java.util.Locale;
import java.util.stream.Collectors;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;

/** Models often don't know which model they are, and make something up. */
@Component
class ModelInfoTool implements AssistantTool {

    private static final ToolDefinition DEFINITION = new ToolDefinition(
            "model_info",
            "Tells which model is answering, how it runs, and what it can do. Use it when asked about yourself.",
            """
            {"type":"object","additionalProperties":false,"properties":{}}""",
            null, Duration.ofSeconds(1), 500);

    @Override
    public ToolDefinition definition() {
        return DEFINITION;
    }

    @Override
    public ToolResult execute(JsonNode arguments, ToolContext context) {
        Model m = context.model();
        String can = m.capabilities().stream().map(c -> c.name().toLowerCase(Locale.ROOT)).sorted().collect(Collectors.joining(", "));
        String text = """
                You are %s (%s in Ollama), running locally on the user's computer in Codefarm AI.
                Context window: %d tokens, of which up to %d for an answer.
                Capabilities: %s.%s""".formatted(m.displayName(), m.runtimeModel(), m.contextWindow(), m.maxOutputTokens(), can,
                m.can(ModelCapability.THINKING) ? "" : " You don't show reasoning.");
        return ToolResult.text(text, m.displayName());
    }
}
