package in.codefarm.ai.support;

import static org.assertj.core.api.Assertions.assertThat;

import com.jayway.jsonpath.JsonPath;
import in.codefarm.ai.contract.OpenApiContract;
import jakarta.servlet.http.Cookie;
import java.io.UnsupportedEncodingException;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;
import org.springframework.test.web.servlet.request.AbstractMockHttpServletRequestBuilder;

/** Behaves like one browser: keeps cookies, and returns the CSRF cookie as a header on writes. */
public class Browser {

    private static final String PREFIX = "/api/v1";

    private final MockMvcTester mvc;
    private final Map<String, Cookie> cookies = new LinkedHashMap<>();

    public Browser(MockMvcTester mvc) {
        this.mvc = mvc;
        get("/health");
    }

    /** A browser with a new account, signed in. */
    public static Browser signedIn(MockMvcTester mvc) {
        Browser browser = new Browser(mvc);
        browser.register(UUID.randomUUID() + "@example.com", "correct horse battery").expect(201, "User");
        return browser;
    }

    public Reply register(String email, String password) {
        return post("/auth/register", "{\"email\":\"%s\",\"password\":\"%s\",\"displayName\":\"Test User\"}".formatted(email, password));
    }

    public Reply get(String path) {
        return send(HttpMethod.GET, path, null, Map.of());
    }

    public Reply get(String path, Map<String, String> headers) {
        return send(HttpMethod.GET, path, null, headers);
    }

    public Reply post(String path, String json) {
        return send(HttpMethod.POST, path, json, Map.of());
    }

    public Reply patch(String path, String json) {
        return send(HttpMethod.PATCH, path, json, Map.of());
    }

    public Reply put(String path, String json) {
        return send(HttpMethod.PUT, path, json, Map.of());
    }

    public Reply delete(String path) {
        return send(HttpMethod.DELETE, path, null, Map.of());
    }

    /** Sends one file, as a form does. */
    public Reply upload(String path, String fileName, byte[] content) {
        return send(mvc.post().uri(PREFIX + path).multipart().file(new MockMultipartFile("file", fileName, null, content)),
                HttpMethod.POST, null, Map.of());
    }

    public Reply send(HttpMethod method, String path, String json, Map<String, String> headers) {
        return send(mvc.method(method).uri(PREFIX + path), method, json, headers);
    }

    private <B extends AbstractMockHttpServletRequestBuilder<B>> Reply send(
            B request, HttpMethod method, String json, Map<String, String> headers) {
        if (!cookies.isEmpty()) {
            request.cookie(cookies.values().toArray(Cookie[]::new));
        }
        if (method != HttpMethod.GET && cookies.containsKey("XSRF-TOKEN")) {
            request.header("X-XSRF-TOKEN", cookies.get("XSRF-TOKEN").getValue());
        }
        if (json != null) {
            request.contentType(MediaType.APPLICATION_JSON).content(json);
        }
        headers.forEach(request::header);
        MvcTestResult result = mvc.perform(request);
        assertThat(result.getUnresolvedException()).isNull();
        for (Cookie cookie : result.getResponse().getCookies()) {
            if (cookie.getMaxAge() == 0) {
                cookies.remove(cookie.getName());
            } else {
                cookies.put(cookie.getName(), cookie);
            }
        }
        return new Reply(result.getResponse());
    }

    public Cookie cookie(String name) {
        return cookies.get(name);
    }

    public void forget(String cookieName) {
        cookies.remove(cookieName);
    }

    public void put(Cookie cookie) {
        cookies.put(cookie.getName(), cookie);
    }

    public record Reply(MockHttpServletResponse response) {

        public int status() {
            return response.getStatus();
        }

        public String body() {
            try {
                return response.getContentAsString();
            } catch (UnsupportedEncodingException e) {
                throw new IllegalStateException(e);
            }
        }

        public <T> T at(String jsonPath) {
            return JsonPath.read(body(), jsonPath);
        }

        /** Checks the status, and the body against a schema of the contract. */
        public Reply expect(int status, String schema) {
            assertThat(status()).as(body()).isEqualTo(status);
            OpenApiContract.assertMatches(schema, body());
            return this;
        }

        public Reply expectProblem(int status, String code) {
            expect(status, "ProblemDetails");
            assertThat(this.<String>at("$.code")).isEqualTo(code);
            return this;
        }
    }
}
