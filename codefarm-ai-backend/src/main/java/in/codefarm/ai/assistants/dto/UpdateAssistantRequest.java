package in.codefarm.ai.assistants.dto;

import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.util.List;
import tools.jackson.databind.JsonNode;

/** What isn't sent stays as it is. A null model means "the user's default", which only a JsonNode can tell apart. */
public record UpdateAssistantRequest(
        @Size(min = 1, max = 60, message = "Use a name of up to 60 characters.")
                @Pattern(regexp = ".*\\S.*", flags = Pattern.Flag.DOTALL, message = "Give the assistant a name.")
                String name,
        @Size(max = 160, message = "Use a description of up to 160 characters.") String description,
        @Size(min = 1, max = 4000, message = "Use up to 4,000 characters of instructions.")
                @Pattern(regexp = ".*\\S.*", flags = Pattern.Flag.DOTALL, message = "Write its instructions.")
                String instructions,
        JsonNode defaultModelId,
        List<String> allowedTools) {

    public boolean isEmpty() {
        return name == null && description == null && instructions == null && defaultModelId == null && allowedTools == null;
    }
}
