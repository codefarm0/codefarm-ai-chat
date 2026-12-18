package in.codefarm.ai.documents.service;

import static org.assertj.core.api.Assertions.assertThat;

import in.codefarm.ai.documents.repository.ChunkRepository.NewChunk;
import in.codefarm.ai.documents.service.ExtractedText.Block;
import in.codefarm.ai.llm.TokenEstimate;
import java.util.List;
import java.util.stream.IntStream;
import org.junit.jupiter.api.Test;

class ChunkerTest {

    /** About 100 tokens. */
    private static String sentences(int from) {
        return String.join(" ", IntStream.range(from, from + 10).mapToObj(i -> "This is the sentence called number" + (char) ('a' + i % 26) + " of it.").toList());
    }

    private static void assertSizes(List<NewChunk> chunks) {
        assertThat(chunks).allSatisfy(c -> assertThat(TokenEstimate.units(c.content())).isBetween(1.0, Chunker.MAX_TOKENS + 1.0));
    }

    @Test
    void shortSectionsAreJoined_andLongOnesStartAChunk() {
        List<NewChunk> chunks = Chunker.split(List.of(
                new Block("# A\nShort.", "A", null), new Block("# B\nAlso short.", "B", null),
                new Block(sentences(0), "B", null), new Block(sentences(1), "B", null), new Block("# C\nNew topic.", "C", null)));
        assertThat(chunks).extracting(NewChunk::heading).containsExactly(null, "C");
        assertThat(chunks.getFirst().content()).startsWith("# A\nShort.\n\n# B\nAlso short.");
        assertThat(chunks.getLast().content()).as("no overlap with another section").isEqualTo("# C\nNew topic.");
    }

    @Test
    void joinedSectionsKeepTheHeadingTheyShare() {
        assertThat(Chunker.split(List.of(new Block("One", "A > B > C", null), new Block("Two", "A > B", null), new Block("Three", "A > D", null))))
                .extracting(NewChunk::heading).containsExactly("A");
    }

    @Test
    void aLongSectionIsSplit_andTheChunksOverlap() {
        List<NewChunk> chunks = Chunker.split(IntStream.range(0, 12).mapToObj(i -> new Block(sentences(i), "A", null)).toList());
        assertThat(chunks).hasSizeBetween(3, 6).allSatisfy(c -> assertThat(c.heading()).isEqualTo("A"));
        assertSizes(chunks);
        String before = chunks.get(0).content();
        String repeated = chunks.get(1).content().split("\n\n")[0];
        assertThat(repeated).startsWith("This is").endsWith("of it.");
        assertThat(before).endsWith(repeated);
    }

    @Test
    void nothingIsTooLong_whateverTheText() {
        for (String text : List.of("word ".repeat(5000), "x".repeat(20_000), "1234567890".repeat(1000), "यह एक लंबा वाक्य है। ".repeat(500),
                "line of code();\n".repeat(800), sentences(0).repeat(30))) {
            List<NewChunk> chunks = Chunker.split(List.of(new Block(text, null, 1)));
            assertSizes(chunks);
            String all = String.join("", chunks.stream().map(NewChunk::content).toList()).replaceAll("\\s", "");
            assertThat(all.length()).as("nothing is lost").isGreaterThanOrEqualTo(text.replaceAll("\\s", "").length());
        }
        assertThat(Chunker.split(List.of())).isEmpty();
    }
}
