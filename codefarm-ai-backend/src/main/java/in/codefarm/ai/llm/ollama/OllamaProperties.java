package in.codefarm.ai.llm.ollama;

import java.net.URI;
import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/** @param silenceTimeout how long a model may send nothing. Loading one into memory counts as silence. */
@ConfigurationProperties("codefarm.ollama")
record OllamaProperties(
        @DefaultValue("http://localhost:11434") URI baseUrl,
        @DefaultValue("2s") Duration statusTimeout,
        @DefaultValue("2m") Duration silenceTimeout) {}
