package in.codefarm.ai.tools;

import in.codefarm.ai.context.PromptTools;
import in.codefarm.ai.llm.Cancellation;
import in.codefarm.ai.llm.Model;
import in.codefarm.ai.llm.ToolCall;
import in.codefarm.ai.llm.ToolSpec;
import java.util.List;
import java.util.UUID;
import tools.jackson.databind.JsonNode;

/** The tool loop's view of the tools. The loop itself belongs to the assistant. */
public interface Tools {

    String INSTRUCTIONS_VERSION = "tools@v2";

    /** What this model may be offered under this policy. Empty if it can't use tools. */
    List<ToolSpec> offeredTo(Model model, ToolPolicy policy);

    /** The names of the built-in tools, available or not: what an assistant's policy may list. */
    java.util.Set<String> builtInNames();

    /** What the offered tools add to the prompt: instructions, and definitions to count. */
    PromptTools prompt(List<ToolSpec> offered);

    /**
     * Checks a call and records it, also when it is refused. Never throws for a bad call: the
     * model is told what was wrong.
     */
    ToolRequest request(ToolContext context, ToolCall call);

    /** Blocks until the user decides, the approval expires, or the answer is stopped. */
    ToolDecision awaitDecision(ToolRequest request, Cancellation cancellation) throws InterruptedException;

    /** Runs a call that was allowed, with the tool's time limit. Stops when the answer is stopped. */
    ToolOutcome run(ToolContext context, UUID executionId, String name, JsonNode arguments, Cancellation cancellation);
}
