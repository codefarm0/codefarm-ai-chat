package in.codefarm.ai.conversation.dto;

import jakarta.validation.constraints.Null;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import tools.jackson.databind.JsonNode;

/** What isn't sent stays as it is. Null is a value for project and assistant, which only a JsonNode can tell apart. */
public record UpdateConversationRequest(
        @Size(max = 200, message = "Use a title of up to 200 characters.")
        @Pattern(regexp = "(?s).*\\S.*", message = "A chat needs a name.")
        String title,
        ConversationStatus status,
        @Null(message = "Changing the model of a chat isn't available yet.") String defaultModelId,
        JsonNode projectId,
        JsonNode assistantId) {

    public boolean isEmpty() {
        return title == null && status == null && projectId == null && assistantId == null;
    }
}
