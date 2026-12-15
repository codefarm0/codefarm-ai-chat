package in.codefarm.ai.assistant.controller;

import in.codefarm.ai.assistant.dto.SendMessageAccepted;
import in.codefarm.ai.assistant.dto.SendMessageRequest;
import in.codefarm.ai.assistant.service.SendMessageService;
import in.codefarm.ai.identity.CurrentUser;
import jakarta.validation.Valid;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
class SendMessageController {

    private final SendMessageService service;
    private final CurrentUser currentUser;

    SendMessageController(SendMessageService service, CurrentUser currentUser) {
        this.service = service;
        this.currentUser = currentUser;
    }

    @PostMapping("/api/v1/conversations/{conversationId}/messages")
    @ResponseStatus(HttpStatus.ACCEPTED)
    SendMessageAccepted sendMessage(@PathVariable UUID conversationId, @Valid @RequestBody SendMessageRequest request) {
        return service.send(currentUser.id(), conversationId, request);
    }
}
