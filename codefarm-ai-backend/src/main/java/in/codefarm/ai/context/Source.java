package in.codefarm.ai.context;

import in.codefarm.ai.documents.Passage;
import java.util.List;
import java.util.UUID;

/**
 * A passage the model was given, under the number it may cite.
 *
 * @param locator for example "p. 4" or "Setup > Ports", or null
 */
public record Source(int marker, UUID documentId, String fileName, String locator, String text) {

    public static Source of(int marker, Passage p) {
        String page = p.page() == null ? null : "p. " + p.page();
        String locator = page != null && p.heading() != null ? page + " · " + p.heading() : page != null ? page : p.heading();
        return new Source(marker, p.documentId(), p.fileName(), locator, p.text());
    }

    /**
     * The passages as data, wherever they go: in front of the question, or as a tool's result. A
     * passage can't close the block early, because its closing tags are changed: a file could
     * otherwise pretend that the user's words begin.
     */
    public static String block(List<Source> sources) {
        StringBuilder block = new StringBuilder("<documents>\n");
        for (Source s : sources) {
            block.append("<document number=\"").append(s.marker()).append("\" file=\"").append(attribute(s.fileName())).append('"');
            if (s.locator() != null) {
                block.append(" location=\"").append(attribute(s.locator())).append('"');
            }
            block.append(">\n").append(neutralize(s.text())).append("\n</document>\n");
        }
        return block.append("</documents>\n\n").toString();
    }

    private static String neutralize(String text) {
        return text.replaceAll("(?i)<(/?)(documents?)\\b", "<$1_$2");
    }

    private static String attribute(String value) {
        return neutralize(value).replace("\"", "'").replace('\n', ' ');
    }
}
