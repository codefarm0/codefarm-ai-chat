package in.codefarm.ai.identity.repository;

import in.codefarm.ai.identity.entity.UserEntity;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jdbc.repository.query.Modifying;
import org.springframework.data.jdbc.repository.query.Query;
import org.springframework.data.repository.ListCrudRepository;

public interface UserRepository extends ListCrudRepository<UserEntity, UUID> {

    Optional<UserEntity> findByEmail(String email);

    @Modifying
    @Query("UPDATE users SET display_name = :displayName, updated_at = now() WHERE id = :id")
    void updateDisplayName(UUID id, String displayName);
}
