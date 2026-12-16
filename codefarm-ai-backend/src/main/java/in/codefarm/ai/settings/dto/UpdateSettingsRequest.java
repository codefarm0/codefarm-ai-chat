package in.codefarm.ai.settings.dto;

import jakarta.validation.constraints.Size;
import tools.jackson.databind.JsonNode;

/** What isn't sent stays as it is. A null model means "the server's default", which only a JsonNode can tell apart. */
public record UpdateSettingsRequest(
        @Size(max = 4000, message = "Use up to 4,000 characters.") String customInstructions,
        JsonNode defaultModelId,
        Boolean memoryEnabled) {

    public boolean isEmpty() {
        return customInstructions == null && defaultModelId == null && memoryEnabled == null;
    }
}
