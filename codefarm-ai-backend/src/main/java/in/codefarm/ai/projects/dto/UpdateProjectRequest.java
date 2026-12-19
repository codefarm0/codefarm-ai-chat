package in.codefarm.ai.projects.dto;

import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/** What isn't sent stays as it is. */
public record UpdateProjectRequest(
        @Size(min = 1, max = 80, message = "Use a name of up to 80 characters.")
                @Pattern(regexp = ".*\\S.*", flags = Pattern.Flag.DOTALL, message = "Give the project a name.")
                String name,
        @Size(max = 4000, message = "Use up to 4,000 characters.") String instructions) {

    public boolean isEmpty() {
        return name == null && instructions == null;
    }
}
