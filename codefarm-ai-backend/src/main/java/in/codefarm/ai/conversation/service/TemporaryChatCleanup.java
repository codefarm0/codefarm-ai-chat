package in.codefarm.ai.conversation.service;

import in.codefarm.ai.conversation.repository.ConversationRepository;
import java.time.Duration;
import java.time.Instant;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** Temporary chats are deleted a day after their last message. Several servers may do this at once. */
@Component
public class TemporaryChatCleanup {

    static final Duration LIFETIME = Duration.ofHours(24);

    private static final Logger log = LoggerFactory.getLogger(TemporaryChatCleanup.class);

    private final ConversationRepository conversations;
    private final ConversationService service;

    public TemporaryChatCleanup(ConversationRepository conversations, ConversationService service) {
        this.conversations = conversations;
        this.service = service;
    }

    /** Also right after a start, for a server that isn't always on. */
    @Scheduled(fixedDelayString = "10m")
    public void deleteExpired() {
        int deleted = 0;
        // One at a time, like a delete by the user: it stops a running answer and removes the chat's files.
        for (ConversationRepository.Expired chat : conversations.findTemporaryBefore(Instant.now().minus(LIFETIME))) {
            try {
                service.deleteIfStillExpired(chat.userId(), chat.id(), Instant.now().minus(LIFETIME));
                deleted++;
            } catch (RuntimeException e) {
                log.warn("Could not delete temporary chat {}", chat.id(), e);
            }
        }
        if (deleted > 0) {
            log.info("Deleted {} temporary chats", deleted);
        }
    }
}
