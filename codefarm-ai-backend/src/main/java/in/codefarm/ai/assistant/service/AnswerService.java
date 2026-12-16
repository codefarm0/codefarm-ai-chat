package in.codefarm.ai.assistant.service;

import in.codefarm.ai.assistant.dto.EditMessageRequest;
import in.codefarm.ai.assistant.dto.RegenerateRequest;
import in.codefarm.ai.assistant.dto.SendMessageAccepted;
import in.codefarm.ai.assistant.dto.SendMessageRequest;
import in.codefarm.ai.assistant.repository.GenerationRepository;
import in.codefarm.ai.assistant.service.GenerationRunner.Job;
import in.codefarm.ai.common.ApiException;
import in.codefarm.ai.common.ErrorCode;
import in.codefarm.ai.context.ContextBuilder;
import in.codefarm.ai.conversation.Conversations;
import in.codefarm.ai.conversation.Conversations.NewTurn;
import in.codefarm.ai.conversation.Conversations.OpenConversation;
import in.codefarm.ai.conversation.Conversations.Turn;
import in.codefarm.ai.llm.InferenceScheduler;
import in.codefarm.ai.llm.Model;
import in.codefarm.ai.llm.ModelCatalog;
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
    private final ContextBuilder contexts;
    private final GenerationRepository generations;
    private final InferenceScheduler scheduler;
    private final GenerationRunner runner;
    private final TransactionOperations transaction;

    AnswerService(
            Conversations conversations,
            ModelCatalog models,
            ContextBuilder contexts,
            GenerationRepository generations,
            InferenceScheduler scheduler,
            GenerationRunner runner,
            TransactionOperations transaction) {
        this.conversations = conversations;
        this.models = models;
        this.contexts = contexts;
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
        private Job job;
        private InferenceScheduler.Ticket ticket;

        Start(UUID userId) {
            this.userId = userId;
        }

        /** Saves a user's message in the way {@code add} says, unless it was sent before. */
        Turn question(OpenConversation conversation, NewTurn sent, BiFunction<OpenConversation, NewTurn, Turn> add) {
            Optional<Turn> earlier = conversations.findTurn(conversation.id(), sent.clientMessageId());
            if (earlier.isPresent()) {
                return earlier.get();
            }
            refuseIfAnswering(conversation);
            Model model = models.get(sent.modelId() == null ? conversation.defaultModelId() : sent.modelId());
            contexts.refuseIfTooLarge(userId, model, sent.text());
            Turn turn = add.apply(conversation, new NewTurn(
                    sent.clientMessageId(), sent.parentMessageId(), sent.text(), model.id(), sent.generationId()));
            prepare(conversation, turn, model);
            return turn;
        }

        /** Joining the line comes last. If it is full, the rollback undoes everything. */
        void prepare(OpenConversation conversation, Turn turn, Model model) {
            generations.insertQueued(turn.generationId(), userId, conversation.id(), turn.assistantMessageId(), model);
            job = new Job(turn.generationId(), userId, conversation.id(), turn.userMessageId(), turn.assistantMessageId(), model);
            ticket = scheduler.join();
        }
    }

    private static void refuseIfAnswering(OpenConversation conversation) {
        if (conversation.answering()) {
            throw new ApiException(ErrorCode.GENERATION_ACTIVE, "Wait for the current answer, or stop it first.");
        }
    }
}
