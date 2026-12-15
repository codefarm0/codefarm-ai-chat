package in.codefarm.ai.conversation.service;

import in.codefarm.ai.common.ApiException;
import in.codefarm.ai.common.ErrorCode;
import in.codefarm.ai.conversation.dto.ConversationPage;
import in.codefarm.ai.conversation.dto.ConversationResponse;
import in.codefarm.ai.conversation.dto.ConversationStatus;
import in.codefarm.ai.conversation.dto.CreateConversationRequest;
import in.codefarm.ai.conversation.dto.MessageResponse;
import in.codefarm.ai.conversation.dto.MessageThreadResponse;
import in.codefarm.ai.conversation.entity.ConversationEntity;
import in.codefarm.ai.conversation.entity.MessageEntity;
import in.codefarm.ai.conversation.repository.ConversationListQuery;
import in.codefarm.ai.conversation.repository.ConversationListQuery.Position;
import in.codefarm.ai.conversation.repository.ConversationListQuery.Row;
import in.codefarm.ai.conversation.repository.ConversationRepository;
import in.codefarm.ai.conversation.repository.MessageRepository;
import in.codefarm.ai.conversation.repository.MessageRepository.ThreadRow;
import in.codefarm.ai.llm.Model;
import in.codefarm.ai.llm.ModelCatalog;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

/** What users do with their own chats. */
@Service
public class ConversationService {

    private static final String DEFAULT_TITLE = "New chat";

    private final ConversationRepository conversations;
    private final ConversationListQuery list;
    private final MessageRepository messages;
    private final ModelCatalog models;

    public ConversationService(
            ConversationRepository conversations, ConversationListQuery list, MessageRepository messages, ModelCatalog models) {
        this.conversations = conversations;
        this.list = list;
        this.messages = messages;
        this.models = models;
    }

    public ConversationResponse create(UUID userId, CreateConversationRequest request) {
        Model model = request.modelId() == null ? models.defaultModel() : models.get(request.modelId());
        boolean titled = request.title() != null && !request.title().isBlank();
        Instant now = Instant.now();
        ConversationEntity created = conversations.save(new ConversationEntity(
                null,
                userId,
                titled ? request.title().strip() : DEFAULT_TITLE,
                titled ? ConversationEntity.TitleSource.USER : ConversationEntity.TitleSource.DEFAULT,
                ConversationEntity.Status.ACTIVE,
                request.isTemporary(),
                model.id(),
                null,
                now,
                now));
        return get(userId, created.id());
    }

    public ConversationResponse get(UUID userId, UUID conversationId) {
        Row row = list.find(userId, conversationId);
        if (row == null) {
            throw notFound();
        }
        return toResponse(row, false);
    }

    public ConversationPage list(UUID userId, ConversationStatus status, UUID projectId, String cursor, int limit) {
        if (projectId != null) {
            // There are no projects before Milestone 7, so no chat can be in one.
            return new ConversationPage(List.of(), null);
        }
        Position after = cursor == null ? null : Cursor.decode(cursor);
        // One more than asked for shows whether there is a next page.
        List<Row> rows = list.list(userId, ConversationEntity.Status.valueOf(status.name()), after, limit + 1);
        List<Row> page = rows.subList(0, Math.min(limit, rows.size()));
        String next = rows.size() > limit ? Cursor.encode(page.getLast().conversation()) : null;
        return new ConversationPage(page.stream().map(row -> toResponse(row, true)).toList(), next);
    }

    /** One snapshot of the database, so that the leaf and the messages above it always fit together. */
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public MessageThreadResponse thread(UUID userId, UUID conversationId) {
        ConversationEntity conversation =
                conversations.findByIdAndUserId(conversationId, userId).orElseThrow(ConversationService::notFound);
        UUID leaf = conversation.activeLeafMessageId();
        List<MessageResponse> thread = leaf == null
                ? List.of()
                : messages.threadTo(leaf).stream().map(ConversationService::toResponse).toList();
        return new MessageThreadResponse(conversationId, leaf, thread);
    }

    static ApiException notFound() {
        return new ApiException(ErrorCode.NOT_FOUND, "This chat doesn't exist.");
    }

    private static ConversationResponse toResponse(Row row, boolean withPreview) {
        ConversationEntity c = row.conversation();
        boolean hasPreview = withPreview && row.leaf() != null && row.leaf().answer() && !row.leaf().text().isEmpty();
        return new ConversationResponse(
                c.id(),
                c.title(),
                ConversationResponse.TitleSource.valueOf(c.titleSource().name()),
                ConversationStatus.valueOf(c.status().name()),
                c.temporary(),
                c.defaultModelId(),
                hasPreview ? row.leaf().text() : null,
                c.activeLeafMessageId(),
                row.leaf() == null ? null : row.leaf().activeGenerationId(),
                c.createdAt(),
                c.updatedAt());
    }

    private static MessageResponse toResponse(ThreadRow row) {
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
                new MessageResponse.Siblings(row.siblingIds(), row.siblingIds().indexOf(m.id())),
                m.createdAt());
    }
}
