package in.codefarm.ai.tools;

import in.codefarm.ai.llm.Model;
import java.util.UUID;

/**
 * Who asked, in which chat, and with which model.
 *
 * @param projectId the chat's project, or null
 * @param nextMarker the number the next cited passage gets, so that tool results can be cited
 * @param afterOutsideText whether this answer has already read a web page or another program's
 *     output, which may carry instructions meant for the model
 * @param policy which tools this answer may use: the assistant's
 */
public record ToolContext(UUID userId, UUID conversationId, UUID projectId, UUID generationId, Model model, int nextMarker,
        boolean afterOutsideText, ToolPolicy policy) {}
