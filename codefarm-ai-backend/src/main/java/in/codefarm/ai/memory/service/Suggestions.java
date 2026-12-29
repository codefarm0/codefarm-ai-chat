package in.codefarm.ai.memory.service;

import in.codefarm.ai.memory.MemoryRequest;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.TreeSet;
import java.util.regex.Pattern;

/**
 * Turns a small model's reply into suggestions, and keeps only those that the message supports. A 7B
 * model writes "Prefers programming" for a line of Python, so every rule here removes something.
 */
final class Suggestions {

    static final int MAX = 3;
    private static final int MAX_LENGTH = 200;

    /**
     * Says something about the writer. Without it, there is nothing to remember and the model isn't
     * asked. A capital I only, because a small i is usually a variable, as in {@code for i in range}.
     */
    private static final Pattern ABOUT_THEMSELVES =
            Pattern.compile("(^|[^\\p{L}'’])(I|I'm|I’m|I've|I’ve|I'd|I’d|[Mm]y|[Ww]e|[Ww]e're|[Ww]e’re|[Oo]ur|[Mm]e)([^\\p{L}'’]|$)");

    private static final Pattern ITEM = Pattern.compile("^\\s*(?:[-*•]|\\d+[.)])\\s+(.+)$");

    /** Words that every suggestion has, and that therefore show nothing. */
    private static final Set<String> COMMON = Set.of(
            "prefers", "prefer", "uses", "use", "using", "works", "work", "working", "learning", "learns", "wants", "likes",
            "the", "and", "for", "with", "over", "their", "from", "into", "about", "has", "have", "is", "are", "was", "will",
            "user", "they", "them", "when", "that", "this", "every", "all", "some", "more", "most", "also", "a", "an", "of",
            "to", "in", "on", "at", "as", "by", "or", "it", "its", "be");

    private Suggestions() {}

    /** Whether a message is worth showing to the model at all. */
    static boolean worthAsking(String message) {
        String text = message.strip();
        return text.length() >= 15 && ABOUT_THEMSELVES.matcher(text).find() && MemoryRequest.parse(text).isEmpty();
    }

    /**
     * @param message what the user wrote, which each suggestion must share a word with
     * @param known the user's memories and suggestions, which aren't suggested again
     */
    static List<String> parse(String reply, String message, Collection<String> known) {
        Set<String> messageWords = words(message);
        Set<Set<String>> seen = new HashSet<>();
        known.forEach(k -> seen.add(words(k)));
        List<String> found = new ArrayList<>();
        for (String line : reply.lines().toList()) {
            var item = ITEM.matcher(line);
            if (!item.matches()) {
                continue;
            }
            String text = MemoryRequest.sentence(item.group(1).replaceAll("\\*\\*|__|`", ""));
            Set<String> own = words(text);
            boolean grounded = own.stream().anyMatch(messageWords::contains);
            // llama3.1 sometimes lists "- NONE" after real items.
            boolean none = text.equalsIgnoreCase("none.");
            if (none || text.length() > MAX_LENGTH || own.isEmpty() || !grounded || Sensitive.personal(text) || !seen.add(own)) {
                continue;
            }
            found.add(text);
            if (found.size() == MAX) {
                break;
            }
        }
        return found;
    }

    /** Lower case, without endings that vary, so that "Kotlin" and "kotlin's" are one word. */
    static Set<String> words(String text) {
        Set<String> words = new TreeSet<>();
        for (String w : text.toLowerCase(Locale.ROOT).split("[^\\p{L}\\p{N}+#]+")) {
            String stem = w.replaceAll("('s|’s|s)$", "");
            if (stem.length() >= 2 && !COMMON.contains(w) && !COMMON.contains(stem)) {
                words.add(stem);
            }
        }
        return words;
    }
}
