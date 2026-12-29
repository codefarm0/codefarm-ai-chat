package in.codefarm.ai.memory;

import java.util.Optional;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * "Remember that I deploy on Fridays." The server recognises it, not the model, so that it works the
 * same with every model, and so that only the user's own words can save a memory. The mock has the
 * same rule, in {@code src/mocks/memory.ts}.
 */
public final class MemoryRequest {

    public static final int MAX_LENGTH = 500;

    private static final Pattern REMEMBER =
            Pattern.compile("^\\s*(?:please\\s+)?remember(?:\\s+that)?[\\s:,]+(.+)$", Pattern.CASE_INSENSITIVE | Pattern.DOTALL);

    private MemoryRequest() {}

    /** What to save, as a sentence. Empty if the message isn't such a request, or is a question about the past. */
    public static Optional<String> parse(String text) {
        Matcher m = REMEMBER.matcher(text);
        if (!m.matches() || text.strip().endsWith("?")) {
            return Optional.empty();
        }
        String content = sentence(m.group(1));
        return content.isEmpty() ? Optional.empty() : Optional.of(cut(content));
    }

    /** Starts with a capital and ends with one full stop. */
    public static String sentence(String text) {
        String t = text.strip().replaceAll("[.!]*$", "").strip();
        if (t.isEmpty()) {
            return "";
        }
        return t.substring(0, t.offsetByCodePoints(0, 1)).toUpperCase() + t.substring(t.offsetByCodePoints(0, 1)) + ".";
    }

    private static String cut(String text) {
        return text.length() <= MAX_LENGTH ? text : text.substring(0, MAX_LENGTH);
    }
}
