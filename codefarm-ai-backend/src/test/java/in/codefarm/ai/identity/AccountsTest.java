package in.codefarm.ai.identity;

import static org.assertj.core.api.Assertions.assertThat;

import in.codefarm.ai.support.Browser;
import in.codefarm.ai.support.PostgresTest;
import jakarta.servlet.http.Cookie;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.assertj.MockMvcTester;

@PostgresTest
class AccountsTest {

    private static final String PASSWORD = "correct horse battery";
    private static final String SESSION = "CODEFARM_SESSION";

    @Autowired MockMvcTester mvc;
    @Autowired JdbcClient jdbc;

    private static String newEmail() {
        return UUID.randomUUID() + "@example.com";
    }

    private static String login(String email, String password, boolean rememberMe) {
        return "{\"email\":\"%s\",\"password\":\"%s\",\"rememberMe\":%s}".formatted(email, password, rememberMe);
    }

    @Test
    void registeringSignsIn_andThePasswordIsHashed() {
        Browser browser = new Browser(mvc);
        String email = newEmail();
        browser.register(email.toUpperCase(), PASSWORD).expect(201, "User");
        Browser.Reply me = browser.get("/auth/me").expect(200, "User");
        assertThat(me.<String>at("$.email")).isEqualTo(email);
        assertThat(me.body()).doesNotContain("password");
        assertThat(jdbc.sql("SELECT password_hash FROM users WHERE email = ?").param(email).query(String.class).single())
                .startsWith("$argon2id$");
    }

    @Test
    void anEmailCanBeUsedOnce_whateverItsCase() {
        String email = newEmail();
        new Browser(mvc).register(email, PASSWORD).expect(201, "User");
        new Browser(mvc).register(email.toUpperCase(), PASSWORD).expectProblem(409, "CONFLICT");
    }

    @Test
    void theDisplayNameCanBeChanged() {
        Browser browser = Browser.signedIn(mvc);
        Browser other = Browser.signedIn(mvc);
        browser.patch("/auth/me", "{\"displayName\":\"  New Name \"}").expect(200, "User");
        assertThat(browser.get("/auth/me").<String>at("$.displayName")).isEqualTo("New Name");
        assertThat(other.get("/auth/me").<String>at("$.displayName")).isEqualTo("Test User");
        browser.patch("/auth/me", "{\"displayName\":\" \"}").expectProblem(400, "VALIDATION_FAILED");
        browser.patch("/auth/me", "{\"displayName\":\"%s\"}".formatted("x".repeat(81))).expectProblem(400, "VALIDATION_FAILED");
        browser.patch("/auth/me", "{}").expectProblem(400, "VALIDATION_FAILED");
    }

    @Test
    void weakOrIncompleteRegistrationsAreRefused() {
        Browser browser = new Browser(mvc);
        assertThat(browser.register(newEmail(), "elevenchars").expectProblem(400, "VALIDATION_FAILED").<String>at("$.errors[0].field"))
                .isEqualTo("password");
        browser.register("not-an-email", PASSWORD).expectProblem(400, "VALIDATION_FAILED");
        browser.post("/auth/register", "{}").expectProblem(400, "VALIDATION_FAILED");
        browser.get("/auth/me").expectProblem(401, "UNAUTHENTICATED");
    }

    @Test
    void aWrongPasswordAndAnUnknownEmailLookTheSame() {
        String email = newEmail();
        new Browser(mvc).register(email, PASSWORD);
        Browser browser = new Browser(mvc);
        String wrong = browser.post("/auth/login", login(email, "something else", true)).expectProblem(401, "UNAUTHENTICATED").body();
        String unknown = browser.post("/auth/login", login(newEmail(), PASSWORD, true)).expectProblem(401, "UNAUTHENTICATED").body();
        assertThat(wrong).isEqualTo(unknown);
    }

    @Test
    void rememberMeDecidesWhetherTheCookieOutlivesTheWindow() {
        String email = newEmail();
        new Browser(mvc).register(email, PASSWORD);

        Browser remembered = new Browser(mvc);
        remembered.post("/auth/login", login(email, PASSWORD, true)).expect(200, "User");
        Cookie cookie = remembered.cookie(SESSION);
        assertThat(cookie.getMaxAge()).isPositive();
        assertThat(cookie.isHttpOnly()).isTrue();
        assertThat(cookie.getAttribute("SameSite")).isEqualTo("Lax");

        Browser notRemembered = new Browser(mvc);
        notRemembered.post("/auth/login", login(email, PASSWORD, false)).expect(200, "User");
        assertThat(notRemembered.cookie(SESSION).getMaxAge()).isEqualTo(-1);
    }

    @Test
    void signingInAgainReplacesTheSession() {
        Browser browser = new Browser(mvc);
        browser.register(newEmail(), PASSWORD);
        Cookie old = browser.cookie(SESSION);
        String email = newEmail();
        browser.register(email, PASSWORD);
        assertThat(browser.cookie(SESSION).getValue()).isNotEqualTo(old.getValue());

        Browser withOldCookie = new Browser(mvc);
        withOldCookie.put(old);
        withOldCookie.get("/auth/me").expectProblem(401, "UNAUTHENTICATED");
    }

    @Test
    void signingOutEndsTheSessionOnTheServer() {
        Browser browser = Browser.signedIn(mvc);
        Cookie session = browser.cookie(SESSION);
        assertThat(browser.post("/auth/logout", null).status()).isEqualTo(204);
        browser.put(session);
        browser.get("/auth/me").expectProblem(401, "UNAUTHENTICATED");
    }

    @Test
    void aWriteWithoutTheCsrfTokenIsRefused() {
        Browser browser = Browser.signedIn(mvc);
        browser.forget("XSRF-TOKEN");
        browser.post("/conversations", "{}").expectProblem(403, "FORBIDDEN");
        // The refusal brings a new cookie, so the web app can try again.
        assertThat(browser.cookie("XSRF-TOKEN")).isNotNull();
        browser.post("/conversations", "{}").expect(201, "Conversation");
    }

    @Test
    void everythingElseNeedsASignIn() {
        Browser browser = new Browser(mvc);
        browser.get("/conversations").expectProblem(401, "UNAUTHENTICATED");
        browser.get("/models").expectProblem(401, "UNAUTHENTICATED");
        browser.get("/generations/" + UUID.randomUUID() + "/events", Map.of("Accept", "text/event-stream"))
                .expectProblem(401, "UNAUTHENTICATED");
    }
}
