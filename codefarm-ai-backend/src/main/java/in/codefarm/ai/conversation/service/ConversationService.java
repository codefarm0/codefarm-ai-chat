package in.codefarm.ai.conversation.service;

import in.codefarm.ai.common.ApiException;
import in.codefarm.ai.common.ErrorCode;
import in.codefarm.ai.conversation.ConversationDeleted;
import in.codefarm.ai.conversation.dto.ConversationExport;
import in.codefarm.ai.conversation.dto.ConversationPage;
import in.codefarm.ai.conversation.dto.ConversationResponse;
import in.codefarm.ai.conversation.dto.ConversationSearchResult;
import in.codefarm.ai.conversation.dto.ConversationStatus;
import in.codefarm.ai.conversation.dto.CreateConversationRequest;
import in.codefarm.ai.conversation.dto.ExportFormat;
import in.codefarm.ai.conversation.dto.MessageResponse;
import in.codefarm.ai.conversation.dto.MessageThreadResponse;
import in.codefarm.ai.conversation.dto.UpdateConversationRequest;
import in.codefarm.ai.conversation.entity.ConversationEntity;
import in.codefarm.ai.conversation.repository.ConversationListQuery;
import in.codefarm.ai.conversation.repository.ConversationListQuery.Leaf;
import in.codefarm.ai.conversation.repository.ConversationListQuery.Position;
import in.codefarm.ai.conversation.repository.ConversationListQuery.Row;
import in.codefarm.ai.conversation.repository.ConversationRepository;
import in.codefarm.ai.conversation.repository.ConversationSearchQuery;
import in.codefarm.ai.conversation.repository.ConversationSearchQuery.Hit;
import in.codefarm.ai.conversation.repository.MessageRepository;
import in.codefarm.ai.llm.Model;
import in.codefarm.ai.llm.ModelCatalog;
import in.codefarm.ai.settings.UserPreferences;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.context.ApplicationEventPublisher;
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
    private final UserPreferences preferences;
    private final ConversationSearchQuery search;
    private final ApplicationEventPublisher events;

    public ConversationService(
            ConversationRepository conversations,
            ConversationListQuery list,
            MessageRepository messages,
            ModelCatalog models,
            UserPreferences preferences,
            ConversationSearchQuery search,
            ApplicationEventPublisher events) {
        this.conversations = conversations;
        this.list = list;
        this.messages = messages;
        this.models = models;
        this.preferences = preferences;
        this.search = search;
        this.events = events;
    }

    public ConversationResponse create(UUID userId, CreateConversationRequest request) {
        Model model = request.modelId() == null ? preferences.modelForNewChats(userId) : models.get(request.modelId());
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
                : messages.threadTo(leaf).stream().map(MessageResponses::from).toList();
        return new MessageThreadResponse(conversationId, leaf, thread);
    }

    public ConversationResponse update(UUID userId, UUID conversationId, UpdateConversationRequest request) {
        if (request.isEmpty()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "Nothing to change.");
        }
        if (request.projectId() != null && !request.projectId().isNull()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "Projects aren't available yet.");
        }
        if (request.assistantId() != null && !request.assistantId().isNull()) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "Assistants aren't available yet.");
        }
        int updated = conversations.update(
                conversationId,
                userId,
                request.title() == null ? null : request.title().strip(),
                request.status() == null ? null : request.status().name(),
                request.defaultModelId() == null ? null : models.get(request.defaultModelId()).id());
        if (updated == 0) {
            throw notFound();
        }
        return get(userId, conversationId);
    }

    /** Shows the branch that goes through this message. The choice is stored, so it survives a refresh. */
    @Transactional
    public MessageThreadResponse switchTo(UUID userId, UUID conversationId, UUID messageId) {
        conversations.findWithLockByIdAndUserId(conversationId, userId).orElseThrow(ConversationService::notFound);
        UUID end = messages.findEndOfBranch(conversationId, messageId)
                .orElseThrow(() -> new ApiException(ErrorCode.VALIDATION_FAILED, "That message isn't in this chat."));
        Leaf leaf = list.find(userId, conversationId).leaf();
        if (leaf != null && leaf.activeGenerationId() != null) {
            throw new ApiException(ErrorCode.GENERATION_ACTIVE, "Wait for the current answer, or stop it first.");
        }
        conversations.showBranch(conversationId, userId, end);
        return thread(userId, conversationId);
    }

    /** The lock waits for a send that is being saved, so that its answer is stopped as well. */
    @Transactional
    public void delete(UUID userId, UUID conversationId) {
        conversations.findWithLockByIdAndUserId(conversationId, userId).orElseThrow(ConversationService::notFound);
        Leaf leaf = list.find(userId, conversationId).leaf();
        conversations.delete(conversationId, userId);
        events.publishEvent(new ConversationDeleted(conversationId, leaf == null ? null : leaf.activeGenerationId()));
    }

    public ConversationSearchResult search(UUID userId, String query, int limit) {
        List<Hit> hits = search.search(userId, query, limit);
        Map<UUID, Row> rows = list.findAll(userId, hits.stream().map(Hit::conversationId).toList()).stream()
                .collect(Collectors.toMap(row -> row.conversation().id(), Function.identity()));
        return new ConversationSearchResult(query, hits.stream()
                // Deleted between the two queries.
                .filter(hit -> rows.containsKey(hit.conversationId()))
                .map(hit -> {
                    ConversationResponse conversation = toResponse(rows.get(hit.conversationId()), false);
                    String snippet = hit.messageId() == null ? conversation.title() : Snippets.around(hit.text(), query);
                    return new ConversationSearchResult.Hit(conversation, snippet, hit.messageId());
                })
                .toList());
    }

    /** The active thread, as it is now. */
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public ConversationExport export(UUID userId, UUID conversationId) {
        ConversationResponse conversation = get(userId, conversationId);
        return new ConversationExport(1, Instant.now(), conversation, thread(userId, conversationId).messages());
    }

    public String toMarkdown(ConversationExport export) {
        return MarkdownExport.write(export);
    }

    public String fileName(ConversationExport export, ExportFormat format) {
        return MarkdownExport.fileName(export.conversation().title(), format);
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
}
