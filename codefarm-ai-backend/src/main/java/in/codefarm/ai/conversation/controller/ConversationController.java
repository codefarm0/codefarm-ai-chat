package in.codefarm.ai.conversation.controller;

import in.codefarm.ai.common.ApiException;
import in.codefarm.ai.common.ErrorCode;
import in.codefarm.ai.conversation.dto.ConversationExport;
import in.codefarm.ai.conversation.dto.ConversationPage;
import in.codefarm.ai.conversation.dto.ConversationResponse;
import in.codefarm.ai.conversation.dto.ConversationSearchResult;
import in.codefarm.ai.conversation.dto.ConversationStatus;
import in.codefarm.ai.conversation.dto.CreateConversationRequest;
import in.codefarm.ai.conversation.dto.ExportFormat;
import in.codefarm.ai.conversation.dto.MessageThreadResponse;
import in.codefarm.ai.conversation.dto.SetActiveLeafRequest;
import in.codefarm.ai.conversation.dto.UpdateConversationRequest;
import in.codefarm.ai.conversation.service.ConversationService;
import in.codefarm.ai.identity.CurrentUser;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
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

    @GetMapping("/search")
    ConversationSearchResult searchConversations(
            @RequestParam String q, @RequestParam(defaultValue = "20") @Min(1) @Max(50) int limit) {
        String query = q.strip();
        if (query.length() < 2 || query.length() > 200) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "Search for 2 to 200 characters.");
        }
        return conversations.search(currentUser.id(), query, limit);
    }

    @PatchMapping("/{conversationId}")
    ConversationResponse updateConversation(
            @PathVariable UUID conversationId, @Valid @RequestBody UpdateConversationRequest request) {
        return conversations.update(currentUser.id(), conversationId, request);
    }

    @DeleteMapping("/{conversationId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void deleteConversation(@PathVariable UUID conversationId) {
        conversations.delete(currentUser.id(), conversationId);
    }

    @GetMapping("/{conversationId}/export")
    ResponseEntity<Object> exportConversation(
            @PathVariable UUID conversationId, @RequestParam(defaultValue = "markdown") ExportFormat format) {
        ConversationExport export = conversations.export(currentUser.id(), conversationId);
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION,
                        "attachment; filename=\"%s\"".formatted(conversations.fileName(export, format)))
                .contentType(format == ExportFormat.JSON
                        ? MediaType.APPLICATION_JSON
                        : new MediaType(MediaType.TEXT_MARKDOWN, StandardCharsets.UTF_8))
                .body(format == ExportFormat.JSON ? export : conversations.toMarkdown(export));
    }

    @GetMapping("/{conversationId}")
    ConversationResponse getConversation(@PathVariable UUID conversationId) {
        return conversations.get(currentUser.id(), conversationId);
    }

    @PutMapping("/{conversationId}/active-leaf")
    MessageThreadResponse setActiveLeaf(@PathVariable UUID conversationId, @Valid @RequestBody SetActiveLeafRequest request) {
        return conversations.switchTo(currentUser.id(), conversationId, request.messageId());
    }

    @GetMapping("/{conversationId}/messages")
    MessageThreadResponse getActiveThread(@PathVariable UUID conversationId) {
        return conversations.thread(currentUser.id(), conversationId);
    }
}
