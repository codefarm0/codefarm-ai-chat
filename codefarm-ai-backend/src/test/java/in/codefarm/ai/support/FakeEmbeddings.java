package in.codefarm.ai.support;

import in.codefarm.ai.llm.EmbeddingGateway;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Vectors without a model: texts are close together if they share words. Some words count as the same,
 * so that a test can tell a search by meaning from one by words.
 */
public final class FakeEmbeddings {

    private static final Map<String, String> SAME = Map.of("automobile", "car", "vehicle", "car");

    private FakeEmbeddings() {}

    public static float[] of(String text) {
        float[] vector = new float[EmbeddingGateway.DIMENSIONS];
        // Never all zeros, because such a vector has no direction.
        vector[0] = 0.1f;
        for (String word : text.toLowerCase(Locale.ROOT).split("[^\\p{L}\\p{N}]+")) {
            vector[1 + Math.floorMod(SAME.getOrDefault(word, word).hashCode(), vector.length - 1)] += 1;
        }
        return vector;
    }

    public static List<float[]> of(List<String> texts) {
        return texts.stream().map(FakeEmbeddings::of).toList();
    }
}
