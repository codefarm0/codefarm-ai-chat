package in.codefarm.ai.assistant.service;

import static org.assertj.core.api.Assertions.assertThat;

import in.codefarm.ai.context.Source;
import in.codefarm.ai.conversation.ContentPart;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class CitationsTest {

    private static final UUID KAFKA = UUID.randomUUID();

    private static Citations given() {
        return new Citations(List.of(
                new Source(1, KAFKA, "kafka.md", "Static membership", null, "Set group.instance.id. " + "More words here. ".repeat(40)),
                new Source(2, UUID.randomUUID(), "book.pdf", "p. 4", null, "A short passage."),
                Source.web(3, "KIP-429", "https://cwiki.apache.org/KIP-429", "Incremental rebalancing.")));
    }

    @Test
    void eachSourceIsCitedOnce_whenItsMarkerIsComplete() {
        Citations citations = given();
        assertThat(citations.newIn("Set it [")).isEmpty();
        assertThat(citations.newIn("Set it [1")).isEmpty();
        assertThat(citations.newIn("Set it [1]")).extracting(ContentPart.Citation::marker).containsExactly(1);
        assertThat(citations.newIn("Set it [1]. Again [1][2] and [7].")).extracting(ContentPart.Citation::marker).containsExactly(2);
        ContentPart.Citation first = given().newIn("[1]").getFirst();
        assertThat(first).extracting(ContentPart.Citation::sourceId, ContentPart.Citation::title, ContentPart.Citation::locator)
                .containsExactly(KAFKA.toString(), "kafka.md", "Static membership");
        assertThat(first.snippet()).startsWith("Set group.instance.id.").endsWith("…").hasSizeLessThanOrEqualTo(301);
    }

    @Test
    void aWebPageIsCitedByItsAddress() {
        ContentPart.Citation web = given().newIn("See [3].").getFirst();
        assertThat(web).extracting(ContentPart.Citation::sourceType, ContentPart.Citation::sourceId, ContentPart.Citation::url, ContentPart.Citation::title)
                .containsExactly("web", "https://cwiki.apache.org/KIP-429", "https://cwiki.apache.org/KIP-429", "KIP-429");
    }

    @Test
    void markersThatCiteNothingAreRemoved_butCodeIsLeftAlone() {
        String answer = """
                Use static membership [1][9]. See also [7].

                ```java
                int x = list[7] + values[1];
                String y = "[7]";
                ```

                In code, `a = [7]` stays. So does args[7] in text.""";
        assertThat(given().clean(answer)).isEqualTo("""
                Use static membership [1]. See also.

                ```java
                int x = list[7] + values[1];
                String y = "[7]";
                ```

                In code, `a = [7]` stays. So does args[7] in text.""");
        assertThat(given().newIn("```\n[2]\n```")).as("not in code").isEmpty();
        assertThat(new Citations(List.of()).clean("No sources [1].")).isEqualTo("No sources.");
    }
}
