package in.codefarm.ai.conversation.dto;

import jakarta.validation.constraints.Null;
import jakarta.validation.constraints.Size;
import java.util.UUID;

public record CreateConversationRequest(
        @Size(max = 200, message = "Use a title of up to 200 characters.") String title,
        String modelId,
        @Null(message = "Assistants aren't available yet.") UUID assistantId,
        @Null(message = "Projects aren't available yet.") UUID projectId,
        Boolean isTemporary) {

    public CreateConversationRequest {
        isTemporary = isTemporary != null && isTemporary;
    }
}
