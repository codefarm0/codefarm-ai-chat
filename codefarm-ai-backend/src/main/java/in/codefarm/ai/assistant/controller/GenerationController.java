package in.codefarm.ai.assistant.controller;

import in.codefarm.ai.assistant.dto.GenerationResponse;
import in.codefarm.ai.assistant.service.GenerationService;
import in.codefarm.ai.assistant.service.GenerationStream;
import in.codefarm.ai.identity.CurrentUser;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.Optional;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/generations/{generationId}")
class GenerationController {

    private static final Logger log = LoggerFactory.getLogger(GenerationController.class);

    private final GenerationService generations;
    private final EventStreamWriter writer;
    private final CurrentUser currentUser;

    GenerationController(GenerationService generations, EventStreamWriter writer, CurrentUser currentUser) {
        this.generations = generations;
        this.writer = writer;
        this.currentUser = currentUser;
    }

    @GetMapping
    GenerationResponse getGeneration(@PathVariable UUID generationId) {
        return generations.get(currentUser.id(), generationId);
    }

    @PostMapping("/cancel")
    @ResponseStatus(HttpStatus.ACCEPTED)
    GenerationResponse cancelGeneration(@PathVariable UUID generationId) {
        return generations.cancel(currentUser.id(), generationId);
    }

    /** The header wins over the parameter. With neither, the stream starts from the first event. */
    @GetMapping("/events")
    void streamGenerationEvents(
            @PathVariable UUID generationId,
            @RequestHeader(name = "Last-Event-ID", required = false) Long lastEventIdHeader,
            @RequestParam(name = "lastEventId", defaultValue = "0") long lastEventIdParameter,
            HttpServletResponse response) {
        UUID userId = currentUser.id();
        long lastEventId = lastEventIdHeader == null ? lastEventIdParameter : lastEventIdHeader;
        Optional<GenerationStream> stream = generations.stream(userId, generationId);
        try {
            if (stream.isPresent()) {
                writer.follow(stream.get(), lastEventId, response);
            } else {
                // Nothing to send if the answer is only just being queued: the client reconnects in a moment.
                writer.writeOnce(generations.lastEvent(userId, generationId).stream().toList(), response);
            }
        } catch (IOException e) {
            // Normal: the tab was closed or reloaded. The answer goes on without it.
            log.debug("Client left the stream of generation {}", generationId);
        }
    }
}
