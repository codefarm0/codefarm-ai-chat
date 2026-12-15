package in.codefarm.ai.health.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.mock;

import in.codefarm.ai.health.dto.HealthResponse;
import in.codefarm.ai.health.repository.DatabaseInfoRepository;
import in.codefarm.ai.llm.ModelRuntime;
import in.codefarm.ai.llm.RuntimeStatus;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataAccessResourceFailureException;

class HealthServiceTest {

    private final DatabaseInfoRepository database = mock();

    @Test
    void isDownWithoutTheDatabase_andDoesNotSayWhy() {
        given(database.describe()).willThrow(new DataAccessResourceFailureException("password for codefarm rejected"));
        ModelRuntime runtime = mock();
        given(runtime.status()).willReturn(new RuntimeStatus(true, "ok"));
        HealthResponse health = new HealthService(database, runtime).check();
        assertThat(health.status()).isEqualTo(HealthResponse.Status.DOWN);
        assertThat(health.components().database().detail()).doesNotContain("password");
    }
}
