package in.codefarm.ai.llm;

/** The models this server offers. */
public interface ModelCatalog {

    /** Throws {@code MODEL_NOT_FOUND} if there is none with this id. */
    Model get(String modelId);

    Model defaultModel();
}
