package in.codefarm.ai.conversation;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonSubTypes;
import com.fasterxml.jackson.annotation.JsonTypeInfo;
import java.util.List;
import java.util.stream.Collectors;

/** A message is a list of these. Stored as JSON, and sent to the web app in the same form. */
@JsonTypeInfo(use = JsonTypeInfo.Id.NAME, property = "type")
@JsonSubTypes({
    @JsonSubTypes.Type(value = ContentPart.Text.class, name = "text"),
    @JsonSubTypes.Type(value = ContentPart.Reasoning.class, name = "reasoning")
})
@JsonInclude(JsonInclude.Include.NON_NULL)
public sealed interface ContentPart {

    record Text(String text) implements ContentPart {}

    /** Shown to the user, never sent back to a model. */
    record Reasoning(String text) implements ContentPart {}

    /** Only what was said: what search reads, and what a model gets to see again. */
    static String plainText(List<ContentPart> content) {
        return content.stream()
                .filter(Text.class::isInstance)
                .map(part -> ((Text) part).text())
                .collect(Collectors.joining("\n"));
    }
}
