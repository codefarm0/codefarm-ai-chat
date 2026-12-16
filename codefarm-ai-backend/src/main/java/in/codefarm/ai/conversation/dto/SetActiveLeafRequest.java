package in.codefarm.ai.conversation.dto;

import jakarta.validation.constraints.NotNull;
import java.util.UUID;

public record SetActiveLeafRequest(@NotNull(message = "messageId is missing.") UUID messageId) {}
