package in.codefarm.ai.conversation.controller;

import in.codefarm.ai.conversation.dto.ConversationPage;
import in.codefarm.ai.conversation.dto.ConversationResponse;
import in.codefarm.ai.conversation.dto.ConversationStatus;
import in.codefarm.ai.conversation.dto.CreateConversationRequest;
import in.codefarm.ai.conversation.dto.MessageThreadResponse;
import in.codefarm.ai.conversation.service.ConversationService;
import in.codefarm.ai.identity.CurrentUser;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** Sending a message is in the assistant module, because it starts an answer. */
@RestController
@RequestMapping("/api/v1/conversations")
class ConversationController {

    private final ConversationService conversations;
    private final CurrentUser currentUser;

    ConversationController(ConversationService conversations, CurrentUser currentUser) {
        this.conversations = conversations;
        this.currentUser = currentUser;
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    ConversationResponse createConversation(@Valid @RequestBody CreateConversationRequest request) {
        return conversations.create(currentUser.id(), request);
    }

    @GetMapping
    ConversationPage listConversations(
            @RequestParam(defaultValue = "active") ConversationStatus status,
            @RequestParam(required = false) UUID projectId,
            @RequestParam(required = false) String cursor,
            @RequestParam(defaultValue = "30") @Min(1) @Max(100) int limit) {
        return conversations.list(currentUser.id(), status, projectId, cursor, limit);
    }

    @GetMapping("/{conversationId}")
    ConversationResponse getConversation(@PathVariable UUID conversationId) {
        return conversations.get(currentUser.id(), conversationId);
    }

    @GetMapping("/{conversationId}/messages")
    MessageThreadResponse getActiveThread(@PathVariable UUID conversationId) {
        return conversations.thread(currentUser.id(), conversationId);
    }
}
