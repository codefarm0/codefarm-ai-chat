package in.codefarm.ai.conversation.service;

import in.codefarm.ai.common.ApiException;
import in.codefarm.ai.common.ErrorCode;
import in.codefarm.ai.conversation.ContentPart;
import in.codefarm.ai.conversation.Conversations;
import in.codefarm.ai.conversation.MessageRole;
import in.codefarm.ai.conversation.MessageStatus;
import in.codefarm.ai.conversation.entity.ConversationEntity;
import in.codefarm.ai.conversation.entity.MessageEntity;
import in.codefarm.ai.conversation.repository.ConversationListQuery;
import in.codefarm.ai.conversation.repository.ConversationListQuery.Leaf;
import in.codefarm.ai.conversation.repository.ConversationRepository;
import in.codefarm.ai.conversation.repository.MessageRepository;
import in.codefarm.ai.conversation.repository.MessageRepository.MessageParent;
import java.util.List;
import java.util.Optional;
import java.util.Collection;
import java.util.Map;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Service
class ConversationTurns implements Conversations {

    private final ConversationRepository conversations;
    private final ConversationListQuery list;
    private final MessageRepository messages;

    ConversationTurns(ConversationRepository conversations, ConversationListQuery list, MessageRepository messages) {
        this.conversations = conversations;
        this.list = list;
        this.messages = messages;
    }

    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public OpenConversation lock(UUID userId, UUID conversationId) {
        ConversationEntity c = conversations
                .findWithLockByIdAndUserId(conversationId, userId)
                .orElseThrow(ConversationService::notFound);
        Leaf leaf = list.find(userId, conversationId).leaf();
        return new OpenConversation(c.id(), c.defaultModelId(), c.activeLeafMessageId(),
                leaf != null && leaf.activeGenerationId() != null, c.temporary(), c.projectId(), c.assistantId());
    }

    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public OpenConversation lockByMessage(UUID userId, UUID messageId) {
        UUID conversationId = messages.findConversationId(messageId, userId)
                .orElseThrow(() -> new ApiException(ErrorCode.NOT_FOUND, "This message doesn't exist."));
        return lock(userId, conversationId);
    }

    @Override
    public Optional<Turn> findTurn(UUID conversationId, UUID clientMessageId) {
        return messages.findTurn(conversationId, clientMessageId)
                .map(t -> new Turn(t.userMessageId(), t.assistantMessageId(), t.generationId()));
    }

    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public Turn addTurn(OpenConversation conversation, NewTurn turn) {
        UUID parent = turn.parentMessageId() == null ? conversation.activeLeafMessageId() : turn.parentMessageId();
        if (turn.parentMessageId() != null && !messages.isAnswerIn(conversation.id(), parent)) {
            throw new ApiException(ErrorCode.VALIDATION_FAILED, "A message can only follow an answer in the same chat.");
        }
        return insertTurn(conversation, parent, turn, turn.attachments());
    }

    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public Turn addTurnBeside(OpenConversation conversation, UUID questionId, NewTurn turn) {
        MessageParent parent = messages.findParentOfQuestion(questionId).orElseThrow(() ->
                new ApiException(ErrorCode.VALIDATION_FAILED, "Only your own messages can be edited."));
        // An edit changes the words. The files stay.
        List<ContentPart.Attachment> files = messages.threadTo(questionId).getLast().message().content().stream()
                .filter(ContentPart.Attachment.class::isInstance)
                .map(ContentPart.Attachment.class::cast)
                .toList();
        return insertTurn(conversation, parent.id(), turn, files);
    }

    /** @param parent null for the first message of a chat */
    private Turn insertTurn(OpenConversation conversation, UUID parent, NewTurn turn, List<ContentPart.Attachment> files) {
        List<ContentPart> content = new java.util.ArrayList<>(files);
        content.add(new ContentPart.Text(turn.text()));
        UUID question = messages.insert(new MessageEntity(
                null,
                conversation.id(),
                parent,
                turn.clientMessageId(),
                MessageRole.USER,
                List.copyOf(content),
                MessageStatus.COMPLETE,
                null,
                null,
                null));
        UUID answer = insertEmptyAnswer(conversation.id(), question, turn.modelId(), turn.generationId());
        conversations.moveToNewTurn(conversation.id(), answer, Titles.from(turn.text()));
        return new Turn(question, answer, turn.generationId());
    }

    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public Turn addAnswerBeside(OpenConversation conversation, UUID answerId, String modelId, UUID generationId) {
        UUID question = messages.findQuestionOf(answerId).orElseThrow(() ->
                new ApiException(ErrorCode.VALIDATION_FAILED, "Only an answer can be generated again."));
        UUID answer = insertEmptyAnswer(conversation.id(), question, modelId, generationId);
        conversations.moveTo(conversation.id(), answer);
        return new Turn(question, answer, generationId);
    }

    private UUID insertEmptyAnswer(UUID conversationId, UUID question, String modelId, UUID generationId) {
        return messages.insert(new MessageEntity(
                null,
                conversationId,
                question,
                null,
                MessageRole.ASSISTANT,
                List.of(),
                MessageStatus.PENDING,
                modelId,
                generationId,
                null));
    }

    @Override
    public Optional<String> modelOf(UUID messageId) {
        return messages.findModelId(messageId);
    }

    @Override
    public List<HistoryMessage> history(UUID messageId) {
        return messages.threadTo(messageId).stream()
                .map(row -> new HistoryMessage(row.message().id(), row.message().conversationId(), row.message().role(),
                        ContentPart.plainText(row.message().content()), ContentPart.attachmentIds(row.message().content())))
                .toList();
    }

    @Override
    public boolean isTemporary(UUID conversationId) {
        return conversations.findTemporary(conversationId).orElse(true);
    }

    @Override
    public Map<UUID, String> titles(UUID userId, Collection<UUID> conversationIds) {
        return list.titles(userId, conversationIds);
    }

    @Override
    public Optional<UUID> projectOf(UUID conversationId) {
        return conversations.findProjectId(conversationId);
    }

    @Override
    public Optional<ActiveBranch> activeBranch(UUID conversationId) {
        return conversations.findLeaf(conversationId)
                .flatMap(leaf -> messages.findModelId(leaf).map(modelId -> new ActiveBranch(modelId, history(leaf))));
    }

    @Override
    public Optional<Untitled> findUntitled(UUID conversationId) {
        return conversations.findLeafOfUntitled(conversationId).map(leaf -> {
            List<MessageEntity> thread = messages.threadTo(leaf).stream().map(MessageRepository.ThreadRow::message).toList();
            return new Untitled(
                    ContentPart.plainText(thread.getFirst().content()),
                    ContentPart.plainText(thread.get(1).content()),
                    thread.getLast().modelId());
        });
    }

    @Override
    public void setGeneratedTitle(UUID conversationId, String title) {
        conversations.setGeneratedTitle(conversationId, title);
    }

    @Override
    public void updateAnswer(UUID messageId, List<ContentPart> content, MessageStatus status) {
        messages.update(messageId, content, status);
    }

    @Override
    public void endAnswer(UUID messageId, MessageStatus status) {
        messages.updateStatus(messageId, status);
    }
}
