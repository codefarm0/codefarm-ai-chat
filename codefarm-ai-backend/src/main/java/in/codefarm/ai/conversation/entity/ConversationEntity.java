package in.codefarm.ai.conversation.entity;

import java.time.Instant;
import java.util.UUID;
import org.springframework.data.annotation.Id;
import org.springframework.data.relational.core.mapping.Column;
import org.springframework.data.relational.core.mapping.Table;

@Table("conversations")
public record ConversationEntity(
        @Id UUID id,
        UUID userId,
        String title,
        TitleSource titleSource,
        Status status,
        @Column("is_temporary") boolean temporary,
        String defaultModelId,
        UUID activeLeafMessageId,
        UUID projectId,
        UUID assistantId,
        Instant createdAt,
        Instant updatedAt) {

    public enum TitleSource {
        DEFAULT,
        GENERATED,
        USER
    }

    public enum Status {
        ACTIVE,
        ARCHIVED
    }
}
