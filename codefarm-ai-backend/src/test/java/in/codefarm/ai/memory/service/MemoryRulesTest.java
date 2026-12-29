package in.codefarm.ai.memory.service;

import static org.assertj.core.api.Assertions.assertThat;

import in.codefarm.ai.memory.MemoryRequest;
import java.util.List;
import org.junit.jupiter.api.Test;

class MemoryRulesTest {

    @Test
    void aRequestToRememberIsRecognised() {
        assertThat(MemoryRequest.parse("Remember that I deploy on Fridays")).hasValue("I deploy on Fridays.");
        assertThat(MemoryRequest.parse("please remember: my editor is vim!")).hasValue("My editor is vim.");
        assertThat(MemoryRequest.parse("  REMEMBER, tabs not spaces")).hasValue("Tabs not spaces.");
        assertThat(MemoryRequest.parse("Remember that " + "x".repeat(600)).orElseThrow()).hasSize(MemoryRequest.MAX_LENGTH);
    }

    @Test
    void otherMessagesAreNot() {
        assertThat(MemoryRequest.parse("Remember that time we talked about Kafka?")).isEmpty();
        assertThat(MemoryRequest.parse("Can you remember that I deploy on Fridays")).isEmpty();
        assertThat(MemoryRequest.parse("Remember")).isEmpty();
        assertThat(MemoryRequest.parse("Remembering things is hard")).isEmpty();
    }

    @Test
    void secretsAreRecognised() {
        assertThat(Sensitive.secret("My password is hunter2")).isTrue();
        assertThat(Sensitive.secret("the api key: abc")).isTrue();
        assertThat(Sensitive.secret("sk-proj-abcdefghijklmnopqrstuvwx")).isTrue();
        assertThat(Sensitive.secret("card 4111 1111 1111 1111")).isTrue();
        assertThat(Sensitive.secret("Deploy key a8f5f167f44f4964e6c998dee827110c3c4a2b9")).isTrue();
        assertThat(Sensitive.secret("Deploys on Fridays with Argo CD 2.13.")).isFalse();
        assertThat(Sensitive.secret("Uses Postgres 18 and Java 25.")).isFalse();
        assertThat(Sensitive.personal("Was diagnosed with diabetes.")).isTrue();
        assertThat(Sensitive.personal("Prefers Kotlin over Java.")).isFalse();
    }

    @Test
    void onlyMessagesAboutTheWriterAreShownToTheModel() {
        assertThat(Suggestions.worthAsking("I work at a bank. How do I store money?")).isTrue();
        assertThat(Suggestions.worthAsking("We deploy with Argo CD, how do I roll back?")).isTrue();
        assertThat(Suggestions.worthAsking("What is 1234 times 5678?")).isFalse();
        assertThat(Suggestions.worthAsking("Fix this: for i in range(10) print(i)")).isFalse();
        assertThat(Suggestions.worthAsking("Remember that I deploy on Fridays")).isFalse();
        assertThat(Suggestions.worthAsking("I?")).isFalse();
    }

    @Test
    void suggestionsMustComeFromTheMessage() {
        String message = "I work at a bank as a backend engineer. How should I store money amounts in Java?";
        String reply = """
                Here is what I found:
                - Works as a **backend engineer**
                - Works at a bank.
                * Prefers programming
                - Has a password hunter2 for the bank
                1. Uses Java.
                - Likes Java a lot.
                """;
        assertThat(Suggestions.parse(reply, message, List.of()))
                .containsExactly("Works as a backend engineer.", "Works at a bank.", "Uses Java.");
        assertThat(Suggestions.parse("NONE", message, List.of())).isEmpty();
        assertThat(Suggestions.parse("- Works at a bank.\n- NONE", "I work at a bank, none of us use Go", List.of()))
                .containsExactly("Works at a bank.");
    }

    @Test
    void whatIsKnownIsNotSuggestedAgain() {
        String message = "I prefer Kotlin, so show examples in Kotlin.";
        assertThat(Suggestions.parse("- Prefers Kotlin.\n- prefers kotlin", message, List.of("Prefers kotlin."))).isEmpty();
        assertThat(Suggestions.parse("- Prefers Kotlin.\n- Prefers Kotlin!", message, List.of())).containsExactly("Prefers Kotlin.");
    }
}
