package in.codefarm.ai.llm.ollama;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import in.codefarm.ai.common.ApiException;
import in.codefarm.ai.common.ErrorCode;
import in.codefarm.ai.support.StubOllama;
import java.net.URI;
import java.time.Duration;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.web.client.RestClient;

class OllamaEmbeddingsTest {

    private static OllamaEmbeddings embeddings(URI url) {
        return new OllamaEmbeddings(RestClient.builder(), new OllamaProperties(url, Duration.ofSeconds(2), Duration.ofSeconds(5)));
    }

    private static void assertFails(OllamaEmbeddings embeddings, ErrorCode code) {
        assertThatThrownBy(() -> embeddings.embedQuestion("Hi")).isInstanceOfSatisfying(ApiException.class,
                e -> assertThat(e.code()).isEqualTo(code));
    }

    @Test
    void passagesAndQuestionsAreMarked_andNothingIsCutSilently() {
        try (var ollama = new StubOllama((request, reply) -> {})) {
            List<float[]> vectors = embeddings(ollama.url()).embedPassages(List.of("One", "Two"));
            assertThat(vectors).hasSize(2).allSatisfy(v -> assertThat(v).hasSize(768));
            embeddings(ollama.url()).embedQuestion("Which?");
            assertThat(ollama.requests).extracting(r -> r.get("input").toString())
                    .containsExactly("[\"search_document: One\",\"search_document: Two\"]", "[\"search_query: Which?\"]");
            assertThat(ollama.requests.getFirst().get("truncate").asBoolean(true)).isFalse();
            assertThat(ollama.requests.getFirst().get("model").asString()).isEqualTo("nomic-embed-text");
        }
    }

    @Test
    void aMissingModelAndAMissingOllamaAreToldApart() {
        try (var ollama = new StubOllama((request, reply) -> {})) {
            ollama.embeddingModelMissing = true;
            assertFails(embeddings(ollama.url()), ErrorCode.MODEL_NOT_FOUND);
        }
        assertFails(embeddings(URI.create("http://localhost:1")), ErrorCode.MODEL_UNAVAILABLE);
    }
}
