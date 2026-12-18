package in.codefarm.ai.llm.ollama;

import in.codefarm.ai.common.ApiException;
import in.codefarm.ai.common.ErrorCode;
import in.codefarm.ai.llm.EmbeddingGateway;
import java.time.Duration;
import java.util.List;
import java.util.concurrent.Semaphore;
import org.springframework.boot.http.client.ClientHttpRequestFactoryBuilder;
import org.springframework.boot.http.client.HttpClientSettings;
import org.springframework.stereotype.Component;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

/** Small enough to work next to an answer, so it has its own permit instead of a place in the line. */
@Component
class OllamaEmbeddings implements EmbeddingGateway {

    private static final String MODEL = "nomic-embed-text";
    /** This model was trained with these words in front, and finds less without them. */
    private static final String PASSAGE = "search_document: ";
    private static final String QUESTION = "search_query: ";

    private final RestClient client;
    /** Fair, so that a search waits for one batch at most while a file is processed. */
    private final Semaphore permit = new Semaphore(1, true);

    OllamaEmbeddings(RestClient.Builder builder, OllamaProperties properties) {
        // The first call may have to load the model.
        var settings = HttpClientSettings.defaults().withTimeouts(properties.statusTimeout(), Duration.ofMinutes(1));
        this.client = builder
                .baseUrl(properties.baseUrl())
                .requestFactory(ClientHttpRequestFactoryBuilder.jdk().build(settings))
                .build();
    }

    /** @param truncate false, because Ollama would otherwise cut long texts without saying so */
    private record Request(String model, List<String> input, boolean truncate, String keep_alive) {}

    private record Response(List<float[]> embeddings) {}

    @Override
    public String model() {
        return MODEL;
    }

    @Override
    public List<float[]> embedPassages(List<String> texts) {
        return embed(texts.stream().map(PASSAGE::concat).toList());
    }

    @Override
    public float[] embedQuestion(String text) {
        return embed(List.of(QUESTION + text)).getFirst();
    }

    private List<float[]> embed(List<String> texts) {
        permit.acquireUninterruptibly();
        try {
            Response response = client.post()
                    .uri("/api/embed")
                    .body(new Request(MODEL, texts, false, "10m"))
                    .retrieve()
                    .body(Response.class);
            if (response == null || response.embeddings() == null || response.embeddings().size() != texts.size()) {
                throw new IllegalStateException("Ollama returned the wrong number of embeddings");
            }
            return response.embeddings();
        } catch (HttpClientErrorException.NotFound e) {
            throw new ApiException(ErrorCode.MODEL_NOT_FOUND,
                    "The embedding model isn't installed. Run \"ollama pull %s\", then retry.".formatted(MODEL), e);
        } catch (RestClientException e) {
            throw new ApiException(ErrorCode.MODEL_UNAVAILABLE, "Couldn't reach the embedding model. Start Ollama, then retry.", e);
        } finally {
            permit.release();
        }
    }
}
