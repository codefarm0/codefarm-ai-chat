package in.codefarm.ai.identity.security;

import in.codefarm.ai.identity.CurrentUser;
import java.util.UUID;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;

@Component
class SecurityCurrentUser implements CurrentUser {

    @Override
    public UUID id() {
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        if (authentication != null && authentication.getPrincipal() instanceof SignedInUser user) {
            return user.id();
        }
        throw new IllegalStateException("Nobody is signed in. Does this path require sign-in?");
    }
}
