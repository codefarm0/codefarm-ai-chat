package in.codefarm.ai.conversation.service;

import static org.assertj.core.api.Assertions.assertThat;

import in.codefarm.ai.conversation.dto.ExportFormat;
import org.junit.jupiter.api.Test;

class MarkdownExportTest {

    @Test
    void fileNamesAreSafe() {
        assertThat(MarkdownExport.fileName("pgvector: HNSW vs IVFFlat", ExportFormat.MARKDOWN)).isEqualTo("pgvector-hnsw-vs-ivfflat.md");
        assertThat(MarkdownExport.fileName("Résumé ☕ notes", ExportFormat.JSON)).isEqualTo("resume-notes.json");
        assertThat(MarkdownExport.fileName("../../\"etc\"\r\n", ExportFormat.JSON)).isEqualTo("etc.json");
        assertThat(MarkdownExport.fileName("???", ExportFormat.MARKDOWN)).isEqualTo("conversation.md");
        assertThat(MarkdownExport.fileName("long ".repeat(40), ExportFormat.MARKDOWN)).hasSizeLessThanOrEqualTo(64);
    }
}
