package in.codefarm.ai.conversation.controller;

import in.codefarm.ai.conversation.dto.FeedbackRequest;
import in.codefarm.ai.conversation.dto.MessageResponse;
import in.codefarm.ai.conversation.service.FeedbackService;
import in.codefarm.ai.identity.CurrentUser;
import java.util.UUID;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/messages")
class FeedbackController {

    private final FeedbackService feedback;
    private final CurrentUser currentUser;

    FeedbackController(FeedbackService feedback, CurrentUser currentUser) {
        this.feedback = feedback;
        this.currentUser = currentUser;
    }

    @PutMapping("/{messageId}/feedback")
    MessageResponse setMessageFeedback(@PathVariable UUID messageId, @RequestBody FeedbackRequest request) {
        return feedback.rate(currentUser.id(), messageId, request);
    }
}
