package in.codefarm.ai.llm;

import java.util.List;

/**
 * Turns texts into vectors that are close together if the texts mean similar things. Throws an
 * {@code ApiException} with a message for the user if the model can't be used.
 */
public interface EmbeddingGateway {

    int DIMENSIONS = 768;

    /** Vectors of different models can't be compared. */
    String model();

    /** One vector for each text, in the same order. */
    List<float[]> embedPassages(List<String> texts);

    float[] embedQuestion(String text);
}
