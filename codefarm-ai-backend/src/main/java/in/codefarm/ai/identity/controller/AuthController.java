package in.codefarm.ai.identity.controller;

import in.codefarm.ai.identity.CurrentUser;
import in.codefarm.ai.identity.dto.LoginRequest;
import in.codefarm.ai.identity.dto.RegisterRequest;
import in.codefarm.ai.identity.dto.UpdateUserRequest;
import in.codefarm.ai.identity.dto.UserResponse;
import in.codefarm.ai.identity.security.SessionSignIn;
import in.codefarm.ai.identity.service.AccountService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** {@code POST /auth/logout} is answered by Spring Security: see SecurityConfiguration. */
@RestController
@RequestMapping("/api/v1/auth")
class AuthController {

    private final AccountService accounts;
    private final SessionSignIn sessions;
    private final CurrentUser currentUser;

    AuthController(AccountService accounts, SessionSignIn sessions, CurrentUser currentUser) {
        this.accounts = accounts;
        this.sessions = sessions;
        this.currentUser = currentUser;
    }

    @PostMapping("/register")
    @ResponseStatus(HttpStatus.CREATED)
    UserResponse register(
            @Valid @RequestBody RegisterRequest body, HttpServletRequest request, HttpServletResponse response) {
        UserResponse user = accounts.register(body);
        sessions.signIn(user.id(), true, request, response);
        return user;
    }

    @PostMapping("/login")
    UserResponse login(@Valid @RequestBody LoginRequest body, HttpServletRequest request, HttpServletResponse response) {
        UserResponse user = accounts.authenticate(body.email(), body.password());
        sessions.signIn(user.id(), body.rememberMe(), request, response);
        return user;
    }

    @GetMapping("/me")
    UserResponse me() {
        return accounts.get(currentUser.id());
    }

    @PatchMapping("/me")
    UserResponse updateMe(@Valid @RequestBody UpdateUserRequest body) {
        return accounts.rename(currentUser.id(), body.displayName().strip());
    }
}
