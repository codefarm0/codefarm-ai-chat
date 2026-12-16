package in.codefarm.ai.llm;

import java.util.Optional;

/** The models this server offers. */
public interface ModelCatalog {

    /** Throws {@code MODEL_NOT_FOUND} if there is none with this id. */
    Model get(String modelId);

    /** Empty if there is none with this id, or it is switched off. */
    Optional<Model> find(String modelId);

    Model defaultModel();
}
