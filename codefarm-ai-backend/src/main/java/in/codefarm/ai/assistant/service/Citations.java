package in.codefarm.ai.assistant.service;

import in.codefarm.ai.context.Source;
import in.codefarm.ai.conversation.ContentPart;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/**
 * Turns {@code [n]} in an answer into citations of the passages the model was given. A number that
 * matches no passage is removed when the answer is saved. Code is left alone, as in the web app,
 * where {@code args[1]} is no citation either.
 */
final class Citations {

    /** The same rule as citations.ts in the web app: not right after a word or a parenthesis. */
    static final Pattern MARKER = Pattern.compile("(?<![\\w)])\\[(\\d{1,2})\\]");
    /** Fenced blocks, then inline code. An unfinished fence counts as code to the end. */
    private static final Pattern CODE = Pattern.compile("(?s)```.*?(```|\\z)|`[^`\\n]*`");
    /** With the space in front, so that "see [9]." becomes "see." */
    private static final Pattern REMOVABLE = Pattern.compile("[ \\t]*" + MARKER.pattern());
    private static final int SNIPPET_LENGTH = 300;

    private final Map<Integer, Source> sources = new java.util.HashMap<>();
    private final Set<Integer> cited = new HashSet<>();

    Citations(List<Source> sources) {
        add(sources);
    }

    /** Passages found later, by a tool. */
    void add(List<Source> more) {
        more.forEach(s -> sources.put(s.marker(), s));
    }

    /** The number the next passage gets. */
    int nextMarker() {
        return sources.keySet().stream().mapToInt(Integer::intValue).max().orElse(0) + 1;
    }

    /** The citations that appeared in the text since the last call, in their order. */
    List<ContentPart.Citation> newIn(String text) {
        List<ContentPart.Citation> found = new ArrayList<>();
        outsideCode(text, (part) -> {
            Matcher m = MARKER.matcher(part);
            while (m.find()) {
                int marker = Integer.parseInt(m.group(1));
                Source source = sources.get(marker);
                if (source != null && cited.add(marker)) {
                    found.add(source.isWeb()
                            ? new ContentPart.Citation(marker, "web", source.url(), source.title(), null, source.url(), snippet(source.text()))
                            : new ContentPart.Citation(marker, "document", source.documentId().toString(), source.title(), source.locator(), null,
                                    snippet(source.text())));
                }
            }
            return part;
        });
        return found;
    }

    /** Without the markers that match no passage. */
    String clean(String text) {
        return outsideCode(text, part -> REMOVABLE.matcher(part).replaceAll(m ->
                sources.containsKey(Integer.parseInt(m.group(1))) ? Matcher.quoteReplacement(m.group()) : ""));
    }

    private static String outsideCode(String text, Function<String, String> change) {
        StringBuilder result = new StringBuilder();
        Matcher code = CODE.matcher(text);
        int from = 0;
        while (code.find()) {
            result.append(change.apply(text.substring(from, code.start()))).append(code.group());
            from = code.end();
        }
        return result.append(change.apply(text.substring(from))).toString();
    }

    /** The start of the passage, ending at a word. */
    static String snippet(String text) {
        String flat = text.strip().replaceAll("\\s+", " ");
        if (flat.length() <= SNIPPET_LENGTH) {
            return flat;
        }
        int end = flat.lastIndexOf(' ', SNIPPET_LENGTH);
        return flat.substring(0, end > SNIPPET_LENGTH / 2 ? end : SNIPPET_LENGTH) + "…";
    }
}
