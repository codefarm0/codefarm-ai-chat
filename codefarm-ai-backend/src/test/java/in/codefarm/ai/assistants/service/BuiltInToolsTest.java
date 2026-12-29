package in.codefarm.ai.assistants.service;

import static org.assertj.core.api.Assertions.assertThat;

import in.codefarm.ai.support.PostgresTest;
import in.codefarm.ai.tools.Tools;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

@PostgresTest
class BuiltInToolsTest {

    @Autowired Tools tools;

    @Test
    void aPolicyMayListExactlyTheBuiltInTools() {
        assertThat(AssistantService.BUILT_IN_TOOLS).isEqualTo(tools.builtInNames());
    }
}
