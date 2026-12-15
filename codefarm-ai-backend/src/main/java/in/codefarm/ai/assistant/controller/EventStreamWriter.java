package in.codefarm.ai.assistant.controller;

import in.codefarm.ai.assistant.dto.GenerationEvent;
import in.codefarm.ai.assistant.service.GenerationStream;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import tools.jackson.databind.json.JsonMapper;

/**
 * Writes events in the Server-Sent Events format. It blocks until the answer ends, which is fine
 * here: a waiting virtual thread costs almost nothing, and it needs no callbacks or timeouts.
 */
@Component
class EventStreamWriter {

    /** Often enough that proxies keep the connection, and that we notice when the client has left. */
    private static final Duration PING_INTERVAL = Duration.ofSeconds(15);

    private final JsonMapper json;

    EventStreamWriter(JsonMapper json) {
        this.json = json;
    }

    void follow(GenerationStream stream, long lastEventId, HttpServletResponse response) throws IOException {
        OutputStream out = open(response);
        long last = lastEventId;
        try {
            while (true) {
                GenerationStream.Batch batch = stream.after(last, PING_INTERVAL);
                write(out, batch.events().isEmpty() && !batch.ended() ? ": ping\n\n" : format(batch.events()));
                if (batch.ended()) {
                    return;
                }
                if (!batch.events().isEmpty()) {
                    last = batch.events().getLast().id();
                }
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    void writeOnce(List<GenerationEvent> events, HttpServletResponse response) throws IOException {
        write(open(response), format(events));
    }

    private static OutputStream open(HttpServletResponse response) throws IOException {
        response.setContentType(MediaType.TEXT_EVENT_STREAM_VALUE);
        response.setCharacterEncoding(StandardCharsets.UTF_8);
        response.setHeader(HttpHeaders.CACHE_CONTROL, "no-store");
        OutputStream out = response.getOutputStream();
        write(out, "retry: 1000\n\n");
        return out;
    }

    private String format(List<GenerationEvent> events) {
        StringBuilder text = new StringBuilder();
        for (GenerationEvent event : events) {
            text.append("id: ").append(event.id())
                    .append("\nevent: ").append(event.name())
                    .append("\ndata: ").append(json.writeValueAsString(event.data()))
                    .append("\n\n");
        }
        return text.toString();
    }

    private static void write(OutputStream out, String text) throws IOException {
        out.write(text.getBytes(StandardCharsets.UTF_8));
        out.flush();
    }
}
