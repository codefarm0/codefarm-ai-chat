package in.codefarm.ai.assistant.controller;

import in.codefarm.ai.assistant.dto.EditMessageRequest;
import in.codefarm.ai.assistant.dto.RegenerateRequest;
import in.codefarm.ai.assistant.dto.SendMessageAccepted;
import in.codefarm.ai.assistant.dto.SendMessageRequest;
import in.codefarm.ai.assistant.service.AnswerService;
import in.codefarm.ai.identity.CurrentUser;
import jakarta.validation.Valid;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** The requests that start an answer. */
@RestController
@RequestMapping("/api/v1")
class MessageController {

    private final AnswerService answers;
    private final CurrentUser currentUser;

    MessageController(AnswerService answers, CurrentUser currentUser) {
        this.answers = answers;
        this.currentUser = currentUser;
    }

    @PostMapping("/conversations/{conversationId}/messages")
    @ResponseStatus(HttpStatus.ACCEPTED)
    SendMessageAccepted sendMessage(@PathVariable UUID conversationId, @Valid @RequestBody SendMessageRequest request) {
        return answers.send(currentUser.id(), conversationId, request);
    }

    @PostMapping("/messages/{messageId}/edit")
    @ResponseStatus(HttpStatus.ACCEPTED)
    SendMessageAccepted editMessage(@PathVariable UUID messageId, @Valid @RequestBody EditMessageRequest request) {
        return answers.edit(currentUser.id(), messageId, request);
    }

    @PostMapping("/messages/{messageId}/regenerate")
    @ResponseStatus(HttpStatus.ACCEPTED)
    SendMessageAccepted regenerateMessage(
            @PathVariable UUID messageId, @RequestBody(required = false) RegenerateRequest request) {
        return answers.regenerate(currentUser.id(), messageId, request == null ? new RegenerateRequest(null) : request);
    }
}
