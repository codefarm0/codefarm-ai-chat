package in.codefarm.ai.assistant.service;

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
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Function;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionOperations;

/** Starts answers: to a new message, or again to an old one. */
@Service
public class AnswerService {

    private final Conversations conversations;
    private final ModelCatalog models;
    private final GenerationRepository generations;
    private final InferenceScheduler scheduler;
    private final GenerationRunner runner;
    private final TransactionOperations transaction;

    AnswerService(
            Conversations conversations,
            ModelCatalog models,
            GenerationRepository generations,
            InferenceScheduler scheduler,
            GenerationRunner runner,
            TransactionOperations transaction) {
        this.conversations = conversations;
        this.models = models;
        this.generations = generations;
        this.scheduler = scheduler;
        this.runner = runner;
        this.transaction = transaction;
    }

    public SendMessageAccepted send(UUID userId, UUID conversationId, SendMessageRequest request) {
        return start(start -> {
            OpenConversation conversation = conversations.lock(userId, conversationId);
            Optional<Turn> earlier = conversations.findTurn(conversationId, request.clientMessageId());
            if (earlier.isPresent()) {
                return earlier.get();
            }
            refuseIfAnswering(conversation);
            Model model = models.get(request.modelId() == null ? conversation.defaultModelId() : request.modelId());
            refuseIfTooLarge(model, request.text());
            Turn turn = conversations.addTurn(conversation, new NewTurn(
                    request.clientMessageId(), request.parentMessageId(), request.text(), model.id(), UUID.randomUUID()));
            start.prepare(userId, conversation, turn, model);
            return turn;
        });
    }

    /** The earlier answer stays, as another version. Also used for Retry. */
    public SendMessageAccepted regenerate(UUID userId, UUID messageId, RegenerateRequest request) {
        return start(start -> {
            OpenConversation conversation = conversations.lockByMessage(userId, messageId);
            refuseIfAnswering(conversation);
            Model model = models.get(Optional.ofNullable(request.modelId())
                    .or(() -> conversations.modelOf(messageId))
                    .orElse(conversation.defaultModelId()));
            Turn turn = conversations.addAnswerBeside(conversation, messageId, model.id(), UUID.randomUUID());
            start.prepare(userId, conversation, turn, model);
            return turn;
        });
    }

    /** Saves in one transaction, and starts the runner after the commit, which must find the rows. */
    private SendMessageAccepted start(Function<Start, Turn> work) {
        Start start = new Start();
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

        private Job job;
        private InferenceScheduler.Ticket ticket;

        /** Joining the line comes last. If it is full, the rollback undoes everything. */
        void prepare(UUID userId, OpenConversation conversation, Turn turn, Model model) {
            LLMRequest request = new LLMRequest(model, History.fitting(
                    conversations.history(turn.userMessageId()).stream().map(AnswerService::toLLMMessage).toList(),
                    model.maxPromptTokens()));
            generations.insertQueued(turn.generationId(), userId, conversation.id(), turn.assistantMessageId(), model,
                    request.estimatedPromptTokens());
            job = new Job(turn.generationId(), conversation.id(), turn.assistantMessageId(), request);
            ticket = scheduler.join();
        }
    }

    private static void refuseIfAnswering(OpenConversation conversation) {
        if (conversation.answering()) {
            throw new ApiException(ErrorCode.GENERATION_ACTIVE, "Wait for the current answer, or stop it first.");
        }
    }

    /** Ollama cuts a prompt that is too long without saying so, and then answers something else. */
    private static void refuseIfTooLarge(Model model, String text) {
        int estimate = LLMRequest.estimateTokens(text);
        if (estimate > model.maxPromptTokens()) {
            throw new ApiException(ErrorCode.CONTEXT_TOO_LARGE, "This message is about %dK tokens. %s can take %dK, so nothing was sent."
                    .formatted(Math.ceilDiv(estimate, 1024), model.displayName(), model.maxPromptTokens() / 1024));
        }
    }

    private static LLMMessage toLLMMessage(HistoryMessage message) {
        return new LLMMessage(
                message.role() == MessageRole.USER ? LLMMessage.Role.USER : LLMMessage.Role.ASSISTANT, message.text());
    }
}
