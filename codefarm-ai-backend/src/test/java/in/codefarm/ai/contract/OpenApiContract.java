package in.codefarm.ai.contract;

import static org.assertj.core.api.Assertions.assertThat;

import com.networknt.schema.InputFormat;
import com.networknt.schema.Schema;
import com.networknt.schema.SchemaLocation;
import com.networknt.schema.SchemaRegistry;
import com.networknt.schema.SpecificationVersion;
import java.nio.file.Path;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.dataformat.yaml.YAMLMapper;

/** docs/api/openapi.yaml, the same file the web app's types and mock are checked against. */
public final class OpenApiContract {

    private static final String ID = "https://codefarm.ai/openapi.json";
    private static final JsonNode SPEC = new YAMLMapper().readTree(Path.of(System.getProperty("contract.path")).toFile());
    private static final SchemaRegistry REGISTRY = SchemaRegistry.withDefaultDialect(
            SpecificationVersion.DRAFT_2020_12,
            builder -> builder.schemas(Map.of(ID, new JsonMapper().writeValueAsString(SPEC))));

    private OpenApiContract() {}

    /** "GET /conversations/{}": parameter names don't matter, only their positions. */
    public static Set<String> operations() {
        Set<String> operations = new TreeSet<>();
        SPEC.get("paths").properties().forEach(path -> path.getValue().propertyNames().stream()
                .filter(Set.of("get", "post", "put", "patch", "delete")::contains)
                .forEach(method -> operations.add(method.toUpperCase() + " " + normalise(path.getKey()))));
        return operations;
    }

    public static String normalise(String path) {
        return path.replaceAll("\\{[^}]*}", "{}");
    }

    public static Set<String> enumValues(String schema) {
        Set<String> values = new TreeSet<>();
        SPEC.at("/components/schemas/" + schema + "/enum").forEach(value -> values.add(value.asString()));
        return values;
    }

    /** Fails with every mismatch if the JSON doesn't fit the named component schema. */
    public static void assertMatches(String schemaName, String json) {
        Schema schema = REGISTRY.getSchema(SchemaLocation.of(ID + "#/components/schemas/" + schemaName));
        var errors = schema.validate(json, InputFormat.JSON,
                context -> context.executionConfig(config -> config.formatAssertionsEnabled(true)));
        assertThat(errors).as("%s: %s", schemaName, json).isEmpty();
    }
}
