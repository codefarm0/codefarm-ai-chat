package in.codefarm.ai.projects.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record CreateProjectRequest(
        @NotBlank(message = "Give the project a name.") @Size(max = 80, message = "Use a name of up to 80 characters.") String name,
        @Size(max = 4000, message = "Use up to 4,000 characters.") String instructions) {}
