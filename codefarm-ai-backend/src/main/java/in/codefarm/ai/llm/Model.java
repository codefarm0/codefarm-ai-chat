package in.codefarm.ai.llm;

import java.util.Set;

/**
 * A model users can choose.
 *
 * @param contextWindow the context size to run the model with, prompt and answer together
 */
public record Model(
        String id,
        String displayName,
        String runtimeModel,
        Set<ModelCapability> capabilities,
        int contextWindow,
        int maxOutputTokens,
        boolean isDefault) {

    public boolean can(ModelCapability capability) {
        return capabilities.contains(capability);
    }

    public int maxPromptTokens() {
        return contextWindow - maxOutputTokens;
    }
}
