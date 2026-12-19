package in.codefarm.ai.documents.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;

import in.codefarm.ai.documents.DocumentErrorCode;
import in.codefarm.ai.documents.service.ExtractedText.Block;
import in.codefarm.ai.support.Pdfs;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.List;
import org.junit.jupiter.api.Test;

class TextExtractorTest {

    private static List<Block> markdown(String text) {
        return TextExtractor.extract(FileType.MARKDOWN, text.getBytes(StandardCharsets.UTF_8)).blocks();
    }

    @Test
    void everyBlockKnowsItsHeadings() {
        List<Block> blocks = markdown("""
                Intro

                # Setup

                ## Ports ##
                It is 8090.

                Or 8091.
                # Usage
                Run it.
                """);
        assertThat(blocks).extracting(Block::heading, Block::text).containsExactly(
                tuple(null, "Intro"),
                tuple("Setup", "# Setup"),
                tuple("Setup > Ports", "## Ports ##\nIt is 8090."),
                tuple("Setup > Ports", "Or 8091."),
                tuple("Usage", "# Usage\nRun it."));
    }

    @Test
    void codeStaysTogether_andItsCommentsAreNoHeadings() {
        List<Block> blocks = markdown("# Run\n\n```bash\n# not a heading\n\npnpm dev\n```\n\nDone.");
        assertThat(blocks).extracting(Block::heading, Block::text).containsExactly(
                tuple("Run", "# Run\n\n```bash\n# not a heading\n\npnpm dev\n```".replace("# Run\n\n", "# Run\n")),
                tuple("Run", "Done."));
    }

    @Test
    void mdxAndFrontMatterBecomeText() {
        List<Block> blocks = markdown("""
                ---
                title: "Static membership"
                order: 3
                ---
                import Callout from '../components/Callout'

                <Callout type="tip">
                Set group.instance.id.
                </Callout>

                ```jsx
                <Callout type="tip" />
                ```
                """);
        assertThat(blocks).extracting(Block::heading).containsOnly("Static membership");
        String all = String.join("\n", blocks.stream().map(Block::text).toList());
        assertThat(all).contains("Set group.instance.id.", "```jsx\n<Callout type=\"tip\" />\n```")
                .doesNotContain("import Callout", "order: 3", "<Callout type=\"tip\">\n");
        assertThat(FileType.of("lesson.mdx", "# Hi".getBytes(StandardCharsets.UTF_8))).contains(FileType.MARKDOWN);
    }

    @Test
    void pagesOfAPdfAreKept() {
        ExtractedText text = TextExtractor.extract(FileType.PDF, Pdfs.withPages("First page", "", "Third page"));
        assertThat(text.pageCount()).isEqualTo(3);
        assertThat(text.blocks()).extracting(Block::page, Block::text).containsExactly(tuple(1, "First page"), tuple(3, "Third page"));
    }

    @Test
    void brokenAndProtectedPdfsSayWhy() {
        assertThatThrownBy(() -> TextExtractor.extract(FileType.PDF, "%PDF-1.7 broken".getBytes(StandardCharsets.UTF_8)))
                .isInstanceOfSatisfying(UnreadableFileException.class, e -> assertThat(e.code()).isEqualTo(DocumentErrorCode.EXTRACTION_FAILED))
                .hasMessageContaining("damaged");
        assertThatThrownBy(() -> TextExtractor.extract(FileType.PDF, Pdfs.withPassword("Secret")))
                .hasMessageContaining("password");
    }

    @Test
    void oldEncodingsAndByteOrderMarksAreUnderstood() {
        assertThat(TextExtractor.extract(FileType.TEXT, "Café".getBytes(Charset.forName("windows-1252"))).blocks())
                .extracting(Block::text).containsExactly("Café");
        assertThat(markdown("\uFEFF# Title\nText")).extracting(Block::heading).containsExactly("Title");
    }

    @Test
    void theContentMustFitTheExtension() {
        byte[] text = "Hi".getBytes(StandardCharsets.UTF_8);
        assertThat(FileType.of("a.MD", text)).contains(FileType.MARKDOWN);
        assertThat(FileType.of("a.pdf", text)).isEmpty();
        assertThat(FileType.of("a.txt", Pdfs.withPages("Hi"))).isEmpty();
        assertThat(FileType.of("a.txt", new byte[] {'H', 0, 'i'})).isEmpty();
        assertThat(FileType.of("a.docx", text)).isEmpty();
        assertThat(FileType.of("txt", text)).as("a name without an extension").isEmpty();
    }
}
