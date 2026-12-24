package in.codefarm.ai.tools.service;

import com.networknt.schema.Schema;
import com.networknt.schema.SchemaRegistry;
import com.networknt.schema.SpecificationVersion;
import java.util.List;
import tools.jackson.databind.JsonNode;

/** Checks what a model wrote against a tool's schema. Models get names, types and limits wrong. */
final class ArgumentCheck {

    private static final SchemaRegistry REGISTRY = SchemaRegistry.withDefaultDialect(SpecificationVersion.DRAFT_2020_12);

    private final Schema schema;

    ArgumentCheck(String inputSchema) {
        this.schema = REGISTRY.getSchema(inputSchema);
    }

    /** Empty if they fit; otherwise one line for each problem, for the model to correct. */
    List<String> problems(JsonNode arguments) {
        if (arguments == null || !arguments.isObject()) {
            return List.of("The arguments must be a JSON object.");
        }
        return schema.validate(arguments).stream().map(e -> e.getMessage()).toList();
    }
}
