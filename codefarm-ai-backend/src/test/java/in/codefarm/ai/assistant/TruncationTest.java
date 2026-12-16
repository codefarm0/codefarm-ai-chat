package in.codefarm.ai.assistant;

import static org.assertj.core.api.Assertions.assertThat;

import in.codefarm.ai.context.ContextManifest;
import java.util.List;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

class TruncationTest {

    @ParameterizedTest
    @CsvSource({
        "12000, 11900, NONE",
        "12000, 14336, NONE", // exactly full
        "12000, 14337, SUSPECTED", // more than we allow, so the oldest messages may be gone
        "12000, 16200, SUSPECTED",
        "12000, 8194, SUSPECTED", // one message without its middle: half of the window, plus 2
        "8300, 8194, NONE", // really about half full
        "12000, 5000, NONE", // Java code needs far fewer tokens than estimated
    })
    void theCountGivesItAway(int estimate, int counted, Truncation expected) {
        assertThat(Truncation.of(counted, new ContextManifest(16_384, estimate, 2048, List.of()))).isEqualTo(expected);
    }
}
