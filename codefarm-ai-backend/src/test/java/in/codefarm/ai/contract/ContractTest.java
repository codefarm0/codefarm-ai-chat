package in.codefarm.ai.contract;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.BDDMockito.given;

import in.codefarm.ai.common.ErrorCode;
import in.codefarm.ai.llm.ModelRuntime;
import in.codefarm.ai.llm.RuntimeStatus;
import in.codefarm.ai.support.PostgresTest;
import java.util.Arrays;
import java.util.List;
import java.util.stream.Collectors;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;

/** The running API against openapi.yaml. Each milestone adds the endpoints it implements. */
@PostgresTest
class ContractTest {

    private static final String PREFIX = "/api/v1";

    @Autowired MockMvcTester mvc;
    @Autowired JdbcClient jdbc;
    @Autowired @Qualifier("requestMappingHandlerMapping") RequestMappingHandlerMapping mappings;
    @MockitoBean ModelRuntime runtime;

    @Test
    void everyEndpointIsInTheContract() {
        List<String> implemented = mappings.getHandlerMethods().keySet().stream()
                .flatMap(info -> info.getPatternValues().stream()
                        .filter(path -> path.startsWith(PREFIX))
                        .flatMap(path -> info.getMethodsCondition().getMethods().stream()
                                .map(method -> method + " " + OpenApiContract.normalise(path.substring(PREFIX.length())))))
                .toList();
        assertThat(implemented).isNotEmpty();
        assertThat(OpenApiContract.operations()).containsAll(implemented);
    }

    @Test
    void errorCodesAreTheSame() {
        assertThat(Arrays.stream(ErrorCode.values()).map(Enum::name).collect(Collectors.toSet()))
                .isEqualTo(OpenApiContract.enumValues("ErrorCode"));
    }

    @Test
    void healthWhenEverythingIsUp() throws Exception {
        given(runtime.status()).willReturn(new RuntimeStatus(true, "Ollama 1.0 at localhost:11434"));
        var result = mvc.get().uri(PREFIX + "/health").exchange();
        assertThat(result).hasStatusOk();
        assertThat(result).bodyJson().extractingPath("$.status").isEqualTo("up");
        assertThat(result).bodyJson().extractingPath("$.components.database.detail").asString().contains("pgvector 0.8.7");
        OpenApiContract.assertMatches("Health", result.getResponse().getContentAsString());
    }

    @Test
    void healthWhenOllamaIsDown() throws Exception {
        given(runtime.status()).willReturn(new RuntimeStatus(false, "No answer"));
        var result = mvc.get().uri(PREFIX + "/health").exchange();
        assertThat(result).hasStatusOk();
        assertThat(result).bodyJson().extractingPath("$.status").isEqualTo("degraded");
        OpenApiContract.assertMatches("Health", result.getResponse().getContentAsString());
    }

    @Test
    void unknownPathsAndWrongMethodsAreProblemDetails() throws Exception {
        var missing = mvc.get().uri(PREFIX + "/nothing-here").exchange();
        assertThat(missing).hasStatus(404).hasContentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON);
        assertThat(missing).bodyJson().extractingPath("$.code").isEqualTo("NOT_FOUND");
        OpenApiContract.assertMatches("ProblemDetails", missing.getResponse().getContentAsString());

        var wrongMethod = mvc.post().uri(PREFIX + "/health").exchange();
        assertThat(wrongMethod).hasStatus(405);
        OpenApiContract.assertMatches("ProblemDetails", wrongMethod.getResponse().getContentAsString());
    }

    @Test
    void theCheckItselfFindsMismatches() {
        assertThatThrownBy(() -> OpenApiContract.assertMatches("Health", "{\"status\":\"fine\"}"))
                .isInstanceOf(AssertionError.class)
                .hasMessageContaining("components");
    }

    @Test
    void vectorExtensionIsInstalled() {
        assertThat(jdbc.sql("SELECT '[1,2,3]'::vector <-> '[1,2,4]'::vector").query(Double.class).single()).isEqualTo(1.0);
    }
}
