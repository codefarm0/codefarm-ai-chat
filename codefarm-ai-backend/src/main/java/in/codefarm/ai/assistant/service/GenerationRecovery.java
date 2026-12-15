package in.codefarm.ai.assistant.service;

import in.codefarm.ai.assistant.repository.GenerationRepository;
import in.codefarm.ai.conversation.Conversations;
import in.codefarm.ai.conversation.MessageStatus;
import java.util.List;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.SmartInitializingSingleton;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionOperations;

/**
 * Answers are written in memory, so a restart ends them. Without this, their chats would count as
 * busy forever. Runs before the web server starts, when no new answer can exist yet.
 */
@Component
class GenerationRecovery implements SmartInitializingSingleton {

    private static final Logger log = LoggerFactory.getLogger(GenerationRecovery.class);

    private final GenerationRepository generations;
    private final Conversations conversations;
    private final TransactionOperations transaction;

    GenerationRecovery(GenerationRepository generations, Conversations conversations, TransactionOperations transaction) {
        this.generations = generations;
        this.conversations = conversations;
        this.transaction = transaction;
    }

    @Override
    public void afterSingletonsInstantiated() {
        transaction.executeWithoutResult(tx -> {
            List<UUID> answers = generations.interruptActive("This answer stopped when the server restarted.");
            answers.forEach(id -> conversations.endAnswer(id, MessageStatus.INTERRUPTED));
            if (!answers.isEmpty()) {
                log.info("Marked {} unfinished answers as interrupted", answers.size());
            }
        });
    }
}
