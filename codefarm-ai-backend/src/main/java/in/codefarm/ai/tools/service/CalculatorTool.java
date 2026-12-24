package in.codefarm.ai.tools.service;

import in.codefarm.ai.tools.ToolContext;
import java.time.Duration;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;

/** Small models get arithmetic wrong. This doesn't. */
@Component
class CalculatorTool implements AssistantTool {

    private static final ToolDefinition DEFINITION = new ToolDefinition(
            "calculator",
            "Calculates an arithmetic expression exactly. Supports + - * / % ^, parentheses and sqrt(). "
                    + "Use it for any arithmetic instead of calculating yourself.",
            """
            {"type":"object","additionalProperties":false,"required":["expression"],
             "properties":{"expression":{"type":"string","minLength":1,"maxLength":200,"description":"For example (17.5 * 4) / 3"}}}""",
            null, Duration.ofSeconds(2), 200);

    @Override
    public ToolDefinition definition() {
        return DEFINITION;
    }

    @Override
    public ToolResult execute(JsonNode arguments, ToolContext context) {
        String expression = arguments.get("expression").asString();
        String result = Arithmetic.format(Arithmetic.evaluate(expression));
        return ToolResult.text(expression.strip() + " = " + result, "= " + result);
    }
}
