package in.codefarm.ai.llm.dto;

import in.codefarm.ai.llm.ModelCapability;
import java.util.Set;

public record ModelResponse(
        String id,
        String displayName,
        String runtimeModel,
        Set<ModelCapability> capabilities,
        int contextWindow,
        int maxOutputTokens,
        boolean isDefault,
        boolean available) {}
