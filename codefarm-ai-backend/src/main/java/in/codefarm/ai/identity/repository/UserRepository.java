package in.codefarm.ai.identity.repository;

import in.codefarm.ai.identity.entity.UserEntity;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.repository.ListCrudRepository;

public interface UserRepository extends ListCrudRepository<UserEntity, UUID> {

    Optional<UserEntity> findByEmail(String email);
}
