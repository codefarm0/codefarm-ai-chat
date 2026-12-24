package in.codefarm.ai.tools.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

class CurrentTimeToolTest {

    private final CurrentTimeTool tool = new CurrentTimeTool(Clock.fixed(Instant.parse("2026-12-20T09:30:00Z"), ZoneId.of("Asia/Kolkata")));

    private String ask(String json) {
        return tool.execute(new JsonMapper().readTree(json), null).forModel();
    }

    @Test
    void theUsersZoneUnlessAnotherIsAsked() {
        assertThat(ask("{}")).isEqualTo("Sunday 20 December 2026, 15:00, UTC+05:30 (Asia/Kolkata)");
        assertThat(ask("{\"timeZone\":\"Asia/Tokyo\"}")).isEqualTo("Sunday 20 December 2026, 18:30, UTC+09:00 (Asia/Tokyo)");
        assertThatThrownBy(() -> ask("{\"timeZone\":\"Mars/Base\"}")).isInstanceOf(ToolFailure.class).hasMessageContaining("isn't a time zone");
    }
}
