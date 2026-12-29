package in.codefarm.ai.assistants.dto;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.util.List;

/** @param defaultModelId null or missing for the user's default */
public record CreateAssistantRequest(
        @NotNull(message = "Give the assistant a name.")
                @Size(min = 1, max = 60, message = "Use a name of up to 60 characters.")
                @Pattern(regexp = ".*\\S.*", flags = Pattern.Flag.DOTALL, message = "Give the assistant a name.")
                String name,
        @Size(max = 160, message = "Use a description of up to 160 characters.") String description,
        @NotNull(message = "Write its instructions.")
                @Size(min = 1, max = 4000, message = "Use up to 4,000 characters of instructions.")
                @Pattern(regexp = ".*\\S.*", flags = Pattern.Flag.DOTALL, message = "Write its instructions.")
                String instructions,
        String defaultModelId,
        List<String> allowedTools) {}
