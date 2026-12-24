package in.codefarm.ai.tools.service;

import in.codefarm.ai.tools.ToolContext;
import tools.jackson.databind.JsonNode;

/** One tool. The arguments have been checked against the schema before {@code execute} is called. */
interface AssistantTool {

    ToolDefinition definition();

    /**
     * Runs in its own thread, which is interrupted when the answer is stopped or the time is up.
     *
     * @throws ToolFailure with a reason the model and the user may read
     */
    ToolResult execute(JsonNode arguments, ToolContext context) throws InterruptedException;
}
