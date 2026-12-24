package in.codefarm.ai.llm;

import tools.jackson.databind.JsonNode;

/**
 * A model asking for a tool. Nothing about it is trusted: the name may not exist and the
 * arguments may not fit.
 *
 * @param id given by the runtime, or made up when it gives none, as Ollama does
 * @param arguments what the model wrote, parsed; a text node if it wasn't valid JSON
 */
public record ToolCall(String id, String name, JsonNode arguments) {}
