package in.codefarm.ai.common.web;

import static org.assertj.core.api.Assertions.assertThat;

import in.codefarm.ai.common.ApiException;
import in.codefarm.ai.common.ErrorCode;
import in.codefarm.ai.contract.OpenApiContract;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.slf4j.MDC;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

class WebErrorsTest {

    record Body(@NotBlank(message = "Message is empty.") String text) {}

    @RestController
    static class SampleController {
        @GetMapping("/busy")
        void busy() {
            throw new ApiException(ErrorCode.MODEL_BUSY, "Try again in a moment.");
        }

        @GetMapping("/crash")
        void crash() {
            throw new IllegalStateException("secret detail");
        }

        @PostMapping("/body")
        void body(@Valid @RequestBody Body body) {}

        @GetMapping("/id")
        String id() {
            return MDC.get(RequestIdFilter.MDC_KEY);
        }
    }

    private final MockMvcTester mvc = MockMvcTester.create(MockMvcBuilders.standaloneSetup(new SampleController())
            .setControllerAdvice(new GlobalExceptionHandler())
            .addFilters(new RequestIdFilter())
            .build());

    private String bodyOf(org.springframework.test.web.servlet.assertj.MvcTestResult result) throws Exception {
        String body = result.getResponse().getContentAsString();
        OpenApiContract.assertMatches("ProblemDetails", body);
        return body;
    }

    @Test
    void refusalsKeepTheirCodeAndMessage() throws Exception {
        var result = mvc.get().uri("/busy").exchange();
        assertThat(result).hasStatus(503);
        assertThat(bodyOf(result)).contains("\"MODEL_BUSY\"", "Try again in a moment.");
    }

    @Test
    void crashesDoNotLeakTheirMessage() throws Exception {
        var result = mvc.get().uri("/crash").exchange();
        assertThat(result).hasStatus(500);
        assertThat(bodyOf(result)).contains("\"INTERNAL\"").doesNotContain("secret");
    }

    @Test
    void invalidFieldsAreListed() throws Exception {
        var result = mvc.post().uri("/body").contentType(MediaType.APPLICATION_JSON).content("{\"text\":\" \"}").exchange();
        assertThat(result).hasStatus(400);
        assertThat(result).bodyJson().extractingPath("$.errors[0].field").isEqualTo("text");
        assertThat(bodyOf(result)).contains("Message is empty.");
    }

    @Test
    void brokenJsonIsAValidationError() throws Exception {
        var result = mvc.post().uri("/body").contentType(MediaType.APPLICATION_JSON).content("{").exchange();
        assertThat(result).hasStatus(400);
        assertThat(bodyOf(result)).contains("\"VALIDATION_FAILED\"");
    }

    @Test
    void aSafeRequestIdIsKept_andClearedAfterwards() throws Exception {
        var result = mvc.get().uri("/id").header(RequestIdFilter.HEADER, "abc-123").exchange();
        assertThat(result.getResponse().getContentAsString()).isEqualTo("abc-123");
        assertThat(result.getResponse().getHeader(RequestIdFilter.HEADER)).isEqualTo("abc-123");
        assertThat(MDC.get(RequestIdFilter.MDC_KEY)).isNull();
    }

    @ParameterizedTest
    @ValueSource(strings = {"two\nlines", "a b", ""})
    void anUnsafeRequestIdIsReplaced(String given) {
        var result = mvc.get().uri("/id").header(RequestIdFilter.HEADER, given).exchange();
        assertThat(result.getResponse().getHeader(RequestIdFilter.HEADER)).isNotEqualTo(given).hasSize(36);
    }
}
