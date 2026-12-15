package in.codefarm.ai.llm.ollama;

import in.codefarm.ai.llm.ModelRuntime;
import in.codefarm.ai.llm.RuntimeStatus;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Collectors;
import org.springframework.boot.http.client.ClientHttpRequestFactoryBuilder;
import org.springframework.boot.http.client.HttpClientSettings;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

@Component
class OllamaRuntime implements ModelRuntime {

    private final RestClient client;
    private final String address;

    OllamaRuntime(RestClient.Builder builder, OllamaProperties properties) {
        var settings = HttpClientSettings.defaults().withTimeouts(properties.statusTimeout(), properties.statusTimeout());
        this.client = builder
                .baseUrl(properties.baseUrl())
                .requestFactory(ClientHttpRequestFactoryBuilder.jdk().build(settings))
                .build();
        this.address = properties.baseUrl().getAuthority();
    }

    private record Version(String version) {}

    private record Tags(List<Tag> models) {}

    private record Tag(String name) {}

    @Override
    public RuntimeStatus status() {
        try {
            Version version = client.get().uri("/api/version").retrieve().body(Version.class);
            if (version == null || version.version() == null) {
                return new RuntimeStatus(false, "Unexpected answer from " + address);
            }
            return new RuntimeStatus(true, "Ollama %s at %s".formatted(version.version(), address));
        } catch (RestClientException e) {
            return new RuntimeStatus(false, "No answer from Ollama at " + address);
        }
    }

    @Override
    public Optional<Set<String>> installedModels() {
        try {
            Tags tags = client.get().uri("/api/tags").retrieve().body(Tags.class);
            return tags == null || tags.models() == null
                    ? Optional.empty()
                    : Optional.of(tags.models().stream().map(Tag::name).collect(Collectors.toUnmodifiableSet()));
        } catch (RestClientException e) {
            return Optional.empty();
        }
    }
}
