package in.codefarm.ai.context;

import in.codefarm.ai.llm.LLMMessage;
import java.util.List;

/**
 * @param promptVersion which system prompt was used, for example "system/general@v1"
 * @param units the size before calibration, see TokenCounter
 */
public record AssembledContext(List<LLMMessage> messages, ContextManifest manifest, String promptVersion, double units) {}
