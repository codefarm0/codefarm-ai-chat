package in.codefarm.ai.conversation.service;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class SnippetsTest {

    @Test
    void showsTheMatchInPlainText() {
        assertThat(Snippets.around("Use **static** `group.instance.id`\n\n```java\nx()\n```", "INSTANCE")).isEqualTo("Use static group.instance.id x()");
        String snippet = Snippets.around("lorem ".repeat(40) + "needle " + "ipsum ".repeat(40), "needle");
        assertThat(snippet).startsWith("…lorem").endsWith("ipsum…").contains("needle").hasSizeLessThanOrEqualTo(162);
    }

    @Test
    void matchesTheStartOfAWord_andSurvivesOddInput() {
        assertThat(Snippets.around("x".repeat(100) + "needle " + "y ".repeat(100) + "needles", "needle")).contains(" needles");
        assertThat(Snippets.around("Some text", "?!")).isEqualTo("Some text");
        assertThat(Snippets.around("z".repeat(500), "z")).hasSize(161);
    }
}
