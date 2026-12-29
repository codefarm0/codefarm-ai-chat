package in.codefarm.ai.memory.dto;

import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/**
 * What isn't sent stays as it is.
 *
 * @param status active or disabled. A memory can't become a suggestion again.
 */
public record UpdateMemoryRequest(
        @Size(min = 1, max = 500, message = "Write a memory of up to 500 characters.")
                @Pattern(regexp = ".*\\S.*", flags = Pattern.Flag.DOTALL, message = "Write a memory of up to 500 characters.")
                String content,
        MemoryStatus status) {

    public boolean isEmpty() {
        return content == null && status == null;
    }
}
