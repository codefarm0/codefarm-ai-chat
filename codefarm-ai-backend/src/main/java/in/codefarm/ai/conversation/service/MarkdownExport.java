package in.codefarm.ai.conversation.service;

import in.codefarm.ai.conversation.ContentPart;
import in.codefarm.ai.conversation.MessageRole;
import in.codefarm.ai.conversation.dto.ConversationExport;
import in.codefarm.ai.conversation.dto.ExportFormat;
import in.codefarm.ai.conversation.dto.MessageResponse;
import java.text.Normalizer;
import java.time.ZoneOffset;
import java.util.Locale;

/** A chat as a text to read. Reasoning is left out; the JSON export has it. */
final class MarkdownExport {

    private static final int MAX_NAME_LENGTH = 60;

    private MarkdownExport() {}

    static String write(ConversationExport export) {
        StringBuilder out = new StringBuilder("# %s\n\n_Exported from Codefarm AI on %s._\n"
                .formatted(export.conversation().title(), export.exportedAt().atOffset(ZoneOffset.UTC).toLocalDate()));
        for (MessageResponse message : export.messages()) {
            String text = ContentPart.plainText(message.content()).strip();
            boolean user = message.role() == MessageRole.USER;
            out.append("\n## ").append(user ? "You" : "Codefarm AI (%s)".formatted(message.modelId())).append("\n\n");
            out.append(!text.isEmpty() || user ? text : "_No answer (%s)._".formatted(message.status().name().toLowerCase(Locale.ROOT)));
            out.append('\n');
        }
        return out.toString();
    }

    /** Safe on every system: {@code kafka-consumer-rebalancing.md}. */
    static String fileName(String title, ExportFormat format) {
        String base = Normalizer.normalize(title, Normalizer.Form.NFKD)
                .replaceAll("\\p{M}", "")
                .toLowerCase(Locale.ROOT)
                .replaceAll("[^a-z0-9]+", "-");
        base = base.substring(0, Math.min(base.length(), MAX_NAME_LENGTH + 1)).replaceAll("^-|-$", "");
        return (base.isEmpty() ? "conversation" : base) + "." + format.extension();
    }
}
