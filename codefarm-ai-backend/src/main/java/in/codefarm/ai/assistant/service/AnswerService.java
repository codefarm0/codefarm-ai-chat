package in.codefarm.ai.assistant.service;

import in.codefarm.ai.assistant.dto.EditMessageRequest;
import in.codefarm.ai.assistant.dto.RegenerateRequest;
import in.codefarm.ai.assistant.dto.SendMessageAccepted;
import in.codefarm.ai.assistant.dto.SendMessageRequest;
import in.codefarm.ai.assistant.repository.GenerationRepository;
import in.codefarm.ai.assistant.service.GenerationRunner.Job;
import in.codefarm.ai.common.ApiException;
import in.codefarm.ai.common.ErrorCode;
import in.codefarm.ai.conversation.Conversations;
import in.codefarm.ai.conversation.Conversations.HistoryMessage;
import in.codefarm.ai.conversation.Conversations.NewTurn;
import in.codefarm.ai.conversation.Conversations.OpenConversation;
import in.codefarm.ai.conversation.Conversations.Turn;
import in.codefarm.ai.conversation.MessageRole;
import in.codefarm.ai.llm.InferenceScheduler;
import in.codefarm.ai.llm.LLMMessage;
import in.codefarm.ai.llm.LLMRequest;
import in.codefarm.ai.llm.Model;
import in.codefarm.ai.llm.ModelCatalog;
import in.codefarm.ai.settings.UserPreferences;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.function.BiFunction;
import java.util.function.Function;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionOperations;

/** Starts answers: to a new message, or again to an old one. */
@Service
public class AnswerService {

    private final Conversations conversations;
    private final ModelCatalog models;
    private final UserPreferences preferences;
    private final GenerationRepository generations;
    private final InferenceScheduler scheduler;
    private final GenerationRunner runner;
    private final TransactionOperations transaction;

    AnswerService(
            Conversations conversations,
            ModelCatalog models,
            UserPreferences preferences,
            GenerationRepository generations,
            InferenceScheduler scheduler,
            GenerationRunner runner,
            TransactionOperations transaction) {
        this.conversations = conversations;
        this.models = models;
        this.preferences = preferences;
        this.generations = generations;
        this.scheduler = scheduler;
        this.runner = runner;
        this.transaction = transaction;
    }

    public SendMessageAccepted send(UUID userId, UUID conversationId, SendMessageRequest request) {
        return start(userId, start -> start.question(
                conversations.lock(userId, conversationId),
                new NewTurn(request.clientMessageId(), request.parentMessageId(), request.text(), request.modelId(), UUID.randomUUID()),
                conversations::addTurn));
    }

    /** The original and everything below it stay, as another version. */
    public SendMessageAccepted edit(UUID userId, UUID messageId, EditMessageRequest request) {
        return start(userId, start -> start.question(
                conversations.lockByMessage(userId, messageId),
                new NewTurn(request.clientMessageId(), null, request.text(), request.modelId(), UUID.randomUUID()),
                (conversation, turn) -> conversations.addTurnBeside(conversation, messageId, turn)));
    }

    /** The earlier answer stays, as another version. Also used for Retry. */
    public SendMessageAccepted regenerate(UUID userId, UUID messageId, RegenerateRequest request) {
        return start(userId, start -> {
            OpenConversation conversation = conversations.lockByMessage(userId, messageId);
            refuseIfAnswering(conversation);
            Model model = models.get(Optional.ofNullable(request.modelId())
                    .or(() -> conversations.modelOf(messageId))
                    .orElse(conversation.defaultModelId()));
            Turn turn = conversations.addAnswerBeside(conversation, messageId, model.id(), UUID.randomUUID());
            start.prepare(conversation, turn, model);
            return turn;
        });
    }

    /** Saves in one transaction, and starts the runner after the commit, which must find the rows. */
    private SendMessageAccepted start(UUID userId, Function<Start, Turn> work) {
        Start start = new Start(userId);
        Turn turn;
        try {
            turn = transaction.execute(tx -> work.apply(start));
        } catch (RuntimeException e) {
            if (start.ticket != null) {
                start.ticket.close();
            }
            throw e;
        }
        if (start.job != null) {
            runner.start(start.job, start.ticket);
        }
        return new SendMessageAccepted(turn.userMessageId(), turn.assistantMessageId(), turn.generationId());
    }

    /** What the runner needs. Stays empty if this message was sent before and has its answer already. */
    private class Start {

        private final UUID userId;
        private final Optional<LLMMessage> system;
        private Job job;
        private InferenceScheduler.Ticket ticket;

        Start(UUID userId) {
            this.userId = userId;
            this.system = SystemPrompt.of(preferences.customInstructions(userId));
        }

        /** Saves a user's message in the way {@code add} says, unless it was sent before. */
        Turn question(OpenConversation conversation, NewTurn sent, BiFunction<OpenConversation, NewTurn, Turn> add) {
            Optional<Turn> earlier = conversations.findTurn(conversation.id(), sent.clientMessageId());
            if (earlier.isPresent()) {
                return earlier.get();
            }
            refuseIfAnswering(conversation);
            Model model = models.get(sent.modelId() == null ? conversation.defaultModelId() : sent.modelId());
            refuseIfTooLarge(model, sent.text(), tokensForMessages(model));
            Turn turn = add.apply(conversation, new NewTurn(
                    sent.clientMessageId(), sent.parentMessageId(), sent.text(), model.id(), sent.generationId()));
            prepare(conversation, turn, model);
            return turn;
        }

        /** Joining the line comes last. If it is full, the rollback undoes everything. */
        void prepare(OpenConversation conversation, Turn turn, Model model) {
            List<LLMMessage> messages = new ArrayList<>();
            system.ifPresent(messages::add);
            messages.addAll(History.fitting(
                    conversations.history(turn.userMessageId()).stream().map(AnswerService::toLLMMessage).toList(),
                    tokensForMessages(model)));
            LLMRequest request = new LLMRequest(model, List.copyOf(messages));
            generations.insertQueued(turn.generationId(), userId, conversation.id(), turn.assistantMessageId(), model,
                    request.estimatedPromptTokens());
            job = new Job(turn.generationId(), conversation.id(), turn.assistantMessageId(), request);
            ticket = scheduler.join();
        }

        private int tokensForMessages(Model model) {
            return model.maxPromptTokens() - system.map(m -> LLMRequest.estimateTokens(m.text())).orElse(0);
        }
    }

    private static void refuseIfAnswering(OpenConversation conversation) {
        if (conversation.answering()) {
            throw new ApiException(ErrorCode.GENERATION_ACTIVE, "Wait for the current answer, or stop it first.");
        }
    }

    /** Ollama cuts a prompt that is too long without saying so, and then answers something else. */
    private static void refuseIfTooLarge(Model model, String text, int maxTokens) {
        int estimate = LLMRequest.estimateTokens(text);
        if (estimate > maxTokens) {
            throw new ApiException(ErrorCode.CONTEXT_TOO_LARGE, "This message is about %dK tokens. %s can take %dK, so nothing was sent."
                    .formatted(Math.ceilDiv(estimate, 1024), model.displayName(), maxTokens / 1024));
        }
    }

    private static LLMMessage toLLMMessage(HistoryMessage message) {
        return new LLMMessage(
                message.role() == MessageRole.USER ? LLMMessage.Role.USER : LLMMessage.Role.ASSISTANT, message.text());
    }
}
