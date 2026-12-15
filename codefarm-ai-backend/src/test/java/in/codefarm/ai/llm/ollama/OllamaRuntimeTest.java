package in.codefarm.ai.llm.ollama;

import static org.assertj.core.api.Assertions.assertThat;

import com.sun.net.httpserver.HttpServer;
import in.codefarm.ai.llm.RuntimeStatus;
import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.URI;
import java.time.Duration;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.web.client.RestClient;

class OllamaRuntimeTest {

    private HttpServer server;

    @BeforeEach
    void start() throws IOException {
        server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        server.start();
    }

    @AfterEach
    void stop() {
        server.stop(0);
    }

    private RuntimeStatus statusWhenItAnswers(int code, String body, Duration delay) {
        server.createContext("/api/version", exchange -> {
            try {
                Thread.sleep(delay);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(code, body.length());
            exchange.getResponseBody().write(body.getBytes());
            exchange.close();
        });
        return status();
    }

    private RuntimeStatus status() {
        URI url = URI.create("http://127.0.0.1:" + server.getAddress().getPort());
        return new OllamaRuntime(RestClient.builder(), new OllamaProperties(url, Duration.ofMillis(300), Duration.ofSeconds(1))).status();
    }

    @Test
    void reportsTheVersion() {
        RuntimeStatus status = statusWhenItAnswers(200, "{\"version\":\"0.40.16\"}", Duration.ZERO);
        assertThat(status.up()).isTrue();
        assertThat(status.detail()).startsWith("Ollama 0.40.16 at 127.0.0.1:");
    }

    @Test
    void isDownOnAnErrorOrAnotherProgram() {
        assertThat(statusWhenItAnswers(500, "{}", Duration.ZERO).up()).isFalse();
        server.removeContext("/api/version");
        assertThat(statusWhenItAnswers(200, "{}", Duration.ZERO).up()).isFalse();
        server.removeContext("/api/version");
        assertThat(statusWhenItAnswers(200, "<html>", Duration.ZERO).up()).isFalse();
    }

    @Test
    void isDownWhenItHangs() {
        assertThat(statusWhenItAnswers(200, "{\"version\":\"1\"}", Duration.ofSeconds(2)).up()).isFalse();
    }

    @Test
    void isDownWhenNothingListens() {
        server.stop(0);
        assertThat(status().up()).isFalse();
    }
}
