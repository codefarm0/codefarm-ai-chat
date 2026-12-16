package in.codefarm.ai.conversation.service;

import in.codefarm.ai.common.ApiException;
import in.codefarm.ai.common.ErrorCode;
import in.codefarm.ai.conversation.Rating;
import in.codefarm.ai.conversation.dto.FeedbackRequest;
import in.codefarm.ai.conversation.dto.MessageResponse;
import in.codefarm.ai.conversation.repository.FeedbackRepository;
import in.codefarm.ai.conversation.repository.MessageRepository;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;

@Service
public class FeedbackService {

    private final MessageRepository messages;
    private final FeedbackRepository feedback;

    public FeedbackService(MessageRepository messages, FeedbackRepository feedback) {
        this.messages = messages;
        this.feedback = feedback;
    }

    @Transactional
    public MessageResponse rate(UUID userId, UUID messageId, FeedbackRequest request) {
        messages.findConversationId(messageId, userId)
                .orElseThrow(() -> new ApiException(ErrorCode.NOT_FOUND, "This message doesn't exist."));
        if (messages.findQuestionOf(messageId).isEmpty()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "Only answers can be rated.");
        }
        Rating rating = parse(request.rating());
        if (rating == null) {
            feedback.delete(userId, messageId);
        } else {
            feedback.save(userId, messageId, rating);
        }
        return MessageResponses.from(messages.threadTo(messageId).getLast());
    }

    private static Rating parse(JsonNode rating) {
        if (rating != null && rating.isNull()) {
            return null;
        }
        return switch (rating == null ? "" : rating.asString()) {
            case "up" -> Rating.UP;
            case "down" -> Rating.DOWN;
            default -> throw new ApiException(ErrorCode.VALIDATION_FAILED, "Rating must be up, down or null.");
        };
    }
}
