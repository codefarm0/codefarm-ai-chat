package in.codefarm.ai.context.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

class TokenCounterTest {

    private final TokenCounter counter = new TokenCounter(TokenCounter.START);

    /** Counted by qwen2.5:7b with Ollama 0.40.16. The estimate may be too high, but hardly ever too low. */
    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
        "कंज्यूमर ग्रुप काफ्का में संदेशों को कई उपभोक्ताओं के बीच बाँटने का एक तरीका है। हर पार्टिशन एक समय में एक ही उपभोक्ता को मिलता है।|117",
        "消费者组是卡夫卡中将消息分配给多个消费者的一种方式。每个分区同一时间只分配给一个消费者。|26",
    })
    void textThatIsNotEnglishIsNotUnderestimated(String text, int counted) {
        assertThat(counter.tokens(text)).isGreaterThanOrEqualTo(counted);
        assertThat(text.length() / 4).as("the usual rule of thumb").isLessThan(counted + 10);
    }

    @Test
    void numbersCountDigitByDigit() {
        assertThat(TokenCounter.units("7919 15838")).isCloseTo(9, within(0.01));
    }

    @Test
    void theRatioStaysPlausible() {
        assertThat(new TokenCounter(0.01).ratio()).isEqualTo(0.9);
        assertThat(new TokenCounter(50).ratio()).isEqualTo(2.0);
    }

    @Test
    void aLongTextLosesItsMiddle() {
        String text = "The start. " + "word ".repeat(2000) + "The end.";
        String shorter = counter.shorten(text, 100);
        assertThat(shorter).startsWith("The start.").contains("[…]").endsWith("The end.");
        assertThat(counter.tokens(shorter)).isBetween(50, 100);
        assertThat(counter.shorten("Short", 100)).isEqualTo("Short");
        assertThat(counter.shorten(text, 0)).isEmpty();
    }
}
