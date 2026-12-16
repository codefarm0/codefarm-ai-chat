package in.codefarm.ai.conversation.service;

import in.codefarm.ai.conversation.dto.MessageResponse;
import in.codefarm.ai.conversation.entity.MessageEntity;
import in.codefarm.ai.conversation.repository.MessageRepository.ThreadRow;

final class MessageResponses {

    private MessageResponses() {}

    static MessageResponse from(ThreadRow row) {
        MessageEntity m = row.message();
        return new MessageResponse(
                m.id(),
                m.conversationId(),
                m.parentMessageId(),
                m.role(),
                m.content(),
                m.status(),
                m.modelId(),
                m.generationId(),
                row.rating(),
                new MessageResponse.Siblings(row.siblingIds(), row.siblingIds().indexOf(m.id())),
                m.createdAt());
    }
}
