package in.codefarm.ai.assistant.service;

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
import in.codefarm.ai.llm.LLMMessage;
import in.codefarm.ai.llm.LLMRequest;
import in.codefarm.ai.llm.Model;
import in.codefarm.ai.llm.ModelCatalog;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionOperations;

@Service
public class SendMessageService {

    private final Conversations conversations;
    private final ModelCatalog models;
    private final GenerationRepository generations;
    private final GenerationRunner runner;
    private final TransactionOperations transaction;

    SendMessageService(
            Conversations conversations,
            ModelCatalog models,
            GenerationRepository generations,
            GenerationRunner runner,
            TransactionOperations transaction) {
        this.conversations = conversations;
        this.models = models;
        this.generations = generations;
        this.runner = runner;
        this.transaction = transaction;
    }

    /** @param job null if this message was sent before and its answer already exists */
    private record Result(Turn turn, Job job) {}

    public SendMessageAccepted send(UUID userId, UUID conversationId, SendMessageRequest request) {
        Result result = transaction.execute(tx -> save(userId, conversationId, request));
        // After the commit: the runner must find the rows, and a rollback must not leave it running.
        if (result.job() != null) {
            runner.start(result.job());
        }
        Turn turn = result.turn();
        return new SendMessageAccepted(turn.userMessageId(), turn.assistantMessageId(), turn.generationId());
    }

    private Result save(UUID userId, UUID conversationId, SendMessageRequest request) {
        OpenConversation conversation = conversations.lock(userId, conversationId);
        Optional<Turn> earlier = conversations.findTurn(conversationId, request.clientMessageId());
        if (earlier.isPresent()) {
            return new Result(earlier.get(), null);
        }
        if (conversation.answering()) {
            throw new ApiException(ErrorCode.GENERATION_ACTIVE, "Wait for the current answer, or stop it first.");
        }
        Model model = models.get(request.modelId() == null ? conversation.defaultModelId() : request.modelId());
        refuseIfTooLarge(model, request.text());

        Turn turn = conversations.addTurn(conversation, new NewTurn(
                request.clientMessageId(), request.parentMessageId(), request.text(), model.id(), UUID.randomUUID()));
        LLMRequest llmRequest = new LLMRequest(model, conversations.history(turn.userMessageId()).stream()
                .filter(message -> !message.text().isBlank())
                .map(SendMessageService::toLLMMessage)
                .toList());
        generations.insertQueued(turn.generationId(), userId, conversationId, turn.assistantMessageId(), model.id(),
                llmRequest.estimatedPromptTokens());
        return new Result(turn, new Job(turn.generationId(), turn.assistantMessageId(), llmRequest));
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
