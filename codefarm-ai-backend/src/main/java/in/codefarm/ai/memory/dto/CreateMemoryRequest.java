package in.codefarm.ai.memory.dto;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

public record CreateMemoryRequest(
        @NotNull(message = "Write a memory of up to 500 characters.")
                @Size(min = 1, max = 500, message = "Write a memory of up to 500 characters.")
                @Pattern(regexp = ".*\\S.*", flags = Pattern.Flag.DOTALL, message = "Write a memory of up to 500 characters.")
                String content) {}
