package in.codefarm.ai.tools;

import in.codefarm.ai.llm.Model;
import java.util.UUID;

/**
 * Who asked, in which chat, and with which model.
 *
 * @param projectId the chat's project, or null
 * @param nextMarker the number the next cited passage gets, so that tool results can be cited
 */
public record ToolContext(UUID userId, UUID conversationId, UUID projectId, UUID generationId, Model model, int nextMarker) {}
