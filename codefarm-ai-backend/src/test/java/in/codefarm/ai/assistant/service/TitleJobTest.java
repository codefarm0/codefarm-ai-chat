package in.codefarm.ai.assistant.service;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

class TitleJobTest {

    @ParameterizedTest
    @CsvSource(delimiter = '|', quoteCharacter = '~', value = {
        "Kafka Consumer Groups|Kafka Consumer Groups",
        "\"Kafka Consumer Groups.\"|Kafka Consumer Groups",
        "**Title:** Kafka Groups|Kafka Groups",
        "Title: “Kafka Groups”|Kafka Groups",
        "# Using `record` in Java|Using `record` in Java",
        "C# Basics|C# Basics",
        "Why use Loom?|Why use Loom?",
    })
    void decorationIsRemoved(String reply, String title) {
        assertThat(TitleJob.clean(reply)).isEqualTo(title);
    }

    @Test
    void onlyTheFirstLineCounts_andLongTitlesAreCutBetweenWords() {
        assertThat(TitleJob.clean("\n  \nKafka\nIt is short.")).isEqualTo("Kafka");
        assertThat(TitleJob.clean("word ".repeat(30))).isEqualTo("word ".repeat(11) + "word…");
        assertThat(TitleJob.clean(" \"\" \n")).isEmpty();
    }
}
