package in.codefarm.ai.conversation.service;

import java.util.Arrays;
import java.util.Comparator;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/** Cuts the part of a message that shows why it was found. */
final class Snippets {

    private static final int LENGTH = 160;
    private static final int LEAD = 50;
    private static final Pattern NOT_A_WORD = Pattern.compile("[^\\p{L}\\p{M}\\p{N}]+");

    private Snippets() {}

    static String around(String markdown, String query) {
        String text = plain(markdown);
        String words = Arrays.stream(NOT_A_WORD.split(query))
                .filter(word -> !word.isEmpty())
                .sorted(Comparator.comparing(String::length).reversed())
                .map(Pattern::quote)
                .collect(Collectors.joining("|"));
        var match = Pattern.compile("(?<![\\p{L}\\p{N}])(?:" + words + ")", Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE).matcher(text);
        return cut(text, !words.isEmpty() && match.find() ? match.start() : 0);
    }

    private static String plain(String markdown) {
        return markdown.replaceAll("```[^\\n]*\\n?", " ").replaceAll("[`*#>|]", "").replaceAll("\\s+", " ").strip();
    }

    /** Starts a little before the match, and cuts between words where it can. */
    private static String cut(String text, int match) {
        int start = Math.max(0, match - LEAD);
        if (start > 0) {
            int space = text.indexOf(' ', start);
            start = space != -1 && space < match ? space + 1 : match;
        }
        int end = Math.min(text.length(), start + LENGTH);
        if (end < text.length()) {
            int space = text.lastIndexOf(' ', end);
            if (space > match) {
                end = space;
            } else if (Character.isHighSurrogate(text.charAt(end - 1))) {
                end--;
            }
        }
        return (start > 0 ? "…" : "") + text.substring(start, end) + (end < text.length() ? "…" : "");
    }
}
