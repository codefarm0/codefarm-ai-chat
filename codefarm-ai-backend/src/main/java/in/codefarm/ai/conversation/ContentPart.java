package in.codefarm.ai.conversation;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonSubTypes;
import com.fasterxml.jackson.annotation.JsonTypeInfo;
import java.util.List;
import tools.jackson.databind.JsonNode;
import java.util.UUID;
import java.util.stream.Collectors;

/** A message is a list of these. Stored as JSON, and sent to the web app in the same form. */
@JsonTypeInfo(use = JsonTypeInfo.Id.NAME, property = "type")
@JsonSubTypes({
    @JsonSubTypes.Type(value = ContentPart.Text.class, name = "text"),
    @JsonSubTypes.Type(value = ContentPart.Reasoning.class, name = "reasoning"),
    @JsonSubTypes.Type(value = ContentPart.Attachment.class, name = "attachment"),
    @JsonSubTypes.Type(value = ContentPart.Citation.class, name = "citation"),
    @JsonSubTypes.Type(value = ContentPart.ToolCall.class, name = "tool_call")
})
@JsonInclude(JsonInclude.Include.NON_NULL)
public sealed interface ContentPart {

    record Text(String text) implements ContentPart {}

    /** Shown to the user, never sent back to a model. */
    record Reasoning(String text) implements ContentPart {}

    /** A file sent with a user's message. The name is kept here, so the message still reads well after the file is deleted. */
    record Attachment(UUID documentId, String fileName, String mimeType, long sizeBytes) implements ContentPart {}

    /**
     * A source that an answer cites as {@code [marker]}. Only markers that match a source given to the
     * model get one.
     *
     * @param locator for example "p. 4" or a heading, or null
     */
    record Citation(int marker, String sourceType, String sourceId, String title, String locator, String url, String snippet)
            implements ContentPart {}

    /**
     * A tool the model asked for, and what became of it.
     *
     * @param status as in the contract: requested, awaiting_approval, running, succeeded, failed, rejected or expired
     */
    record ToolCall(
            UUID executionId, String name, JsonNode arguments, String status, String summary, List<ToolResult> results, Integer durationMs)
            implements ContentPart {

        public ToolCall with(String newStatus, JsonNode newArguments, String newSummary, List<ToolResult> newResults, Integer newDuration) {
            return new ToolCall(executionId, name, newArguments, newStatus, newSummary, newResults, newDuration);
        }
    }

    /** One thing a search tool found, for display. */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    record ToolResult(String title, String url, UUID documentId, String locator) {}

    public static List<UUID> attachmentIds(List<ContentPart> content) {
        return content.stream().filter(Attachment.class::isInstance).map(part -> ((Attachment) part).documentId()).toList();
    }

    /** Only what was said: what search reads, and what a model gets to see again. */
    public static String plainText(List<ContentPart> content) {
        return content.stream()
                .filter(Text.class::isInstance)
                .map(part -> ((Text) part).text())
                .collect(Collectors.joining("\n"));
    }
}
