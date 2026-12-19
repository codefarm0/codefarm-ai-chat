package in.codefarm.ai.context;

import in.codefarm.ai.llm.LLMMessage;
import java.util.List;

/**
 * @param promptVersion which system prompt was used, for example "system/general@v1"
 * @param units the size before calibration, see TokenCounter
 * @param sources the passages in the prompt, by marker. Only these may be cited.
 */
public record AssembledContext(
        List<LLMMessage> messages, ContextManifest manifest, String promptVersion, double units, List<Source> sources) {}
