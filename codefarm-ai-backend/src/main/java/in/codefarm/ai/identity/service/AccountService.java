package in.codefarm.ai.identity.service;

import in.codefarm.ai.common.ApiException;
import in.codefarm.ai.common.ErrorCode;
import in.codefarm.ai.identity.dto.RegisterRequest;
import in.codefarm.ai.identity.dto.UserResponse;
import in.codefarm.ai.identity.entity.UserEntity;
import in.codefarm.ai.identity.repository.UserRepository;
import java.time.Instant;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;

@Service
public class AccountService {

    private final UserRepository users;
    private final PasswordEncoder passwords;
    private final String decoyHash;

    public AccountService(UserRepository users, PasswordEncoder passwords) {
        this.users = users;
        this.passwords = passwords;
        this.decoyHash = passwords.encode(UUID.randomUUID().toString());
    }

    public UserResponse register(RegisterRequest request) {
        Instant now = Instant.now();
        try {
            return toResponse(users.save(new UserEntity(
                    null,
                    normalise(request.email()),
                    passwords.encode(request.password()),
                    request.displayName().strip(),
                    UserEntity.Role.USER,
                    now,
                    now)));
        } catch (DuplicateKeyException e) {
            throw new ApiException(ErrorCode.CONFLICT, "An account with this email already exists.");
        }
    }

    public UserResponse authenticate(String email, String password) {
        Optional<UserEntity> user = users.findByEmail(normalise(email));
        // An unknown email takes as long as a wrong password, so timing doesn't reveal which accounts exist.
        boolean matches = passwords.matches(password, user.map(UserEntity::passwordHash).orElse(decoyHash));
        return user.filter(u -> matches)
                .map(AccountService::toResponse)
                .orElseThrow(() -> new ApiException(ErrorCode.UNAUTHENTICATED, "Email or password is incorrect."));
    }

    public UserResponse get(UUID userId) {
        return users.findById(userId)
                .map(AccountService::toResponse)
                .orElseThrow(() -> new ApiException(ErrorCode.UNAUTHENTICATED, "This account no longer exists."));
    }

    public UserResponse rename(UUID userId, String displayName) {
        users.updateDisplayName(userId, displayName);
        return get(userId);
    }

    private static String normalise(String email) {
        return email.strip().toLowerCase(Locale.ROOT);
    }

    private static UserResponse toResponse(UserEntity user) {
        return new UserResponse(user.id(), user.email(), user.displayName(), UserResponse.Role.valueOf(user.role().name()));
    }
}
