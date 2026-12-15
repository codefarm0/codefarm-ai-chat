package in.codefarm.ai.identity.security;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import java.time.Duration;
import java.util.List;
import java.util.UUID;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.context.SecurityContextRepository;
import org.springframework.stereotype.Component;

/** Starts a session for a user whose password was just checked. */
@Component
public class SessionSignIn {

    /** Set on the request to make the cookie outlive the browser window. */
    static final String REMEMBER_ME = SessionSignIn.class.getName() + ".rememberMe";

    private static final Duration REMEMBERED = Duration.ofDays(30);
    private static final Duration NOT_REMEMBERED = Duration.ofHours(12);

    private final SecurityContextRepository contexts;

    SessionSignIn(SecurityContextRepository contexts) {
        this.contexts = contexts;
    }

    public void signIn(UUID userId, boolean rememberMe, HttpServletRequest request, HttpServletResponse response) {
        // Always a new session, so an id that someone planted before sign-in is worthless.
        HttpSession old = request.getSession(false);
        if (old != null) {
            old.invalidate();
        }
        if (rememberMe) {
            request.setAttribute(REMEMBER_ME, true);
        }
        Duration timeout = rememberMe ? REMEMBERED : NOT_REMEMBERED;
        request.getSession(true).setMaxInactiveInterval((int) timeout.toSeconds());

        SecurityContext context = SecurityContextHolder.createEmptyContext();
        context.setAuthentication(
                UsernamePasswordAuthenticationToken.authenticated(new SignedInUser(userId), null, List.of()));
        SecurityContextHolder.setContext(context);
        contexts.saveContext(context, request, response);
    }
}
