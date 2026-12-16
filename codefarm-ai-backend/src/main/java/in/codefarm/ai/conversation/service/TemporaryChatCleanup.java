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

    public TemporaryChatCleanup(ConversationRepository conversations) {
        this.conversations = conversations;
    }

    /** Also right after a start, for a server that isn't always on. */
    @Scheduled(fixedDelayString = "10m")
    public void deleteExpired() {
        int deleted = conversations.deleteTemporaryBefore(Instant.now().minus(LIFETIME));
        if (deleted > 0) {
            log.info("Deleted {} temporary chats", deleted);
        }
    }
}
