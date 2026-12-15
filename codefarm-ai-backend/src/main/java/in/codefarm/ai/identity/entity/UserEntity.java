package in.codefarm.ai.identity.entity;

import java.time.Instant;
import java.util.UUID;
import org.springframework.data.annotation.Id;
import org.springframework.data.relational.core.mapping.Table;

@Table("users")
public record UserEntity(
        @Id UUID id,
        String email,
        String passwordHash,
        String displayName,
        Role role,
        Instant createdAt,
        Instant updatedAt) {

    public enum Role {
        USER,
        ADMIN
    }
}
