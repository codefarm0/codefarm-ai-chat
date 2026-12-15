package in.codefarm.ai.conversation.service;

import java.util.Arrays;
import java.util.stream.Collectors;

/** Names a chat after its first message, until Milestone 3 lets a model do it. */
final class Titles {

    private static final int WORDS = 6;
    private static final int LENGTH = 60;

    private Titles() {}

    static String from(String text) {
        String title = Arrays.stream(text.strip().split("\\s+")).limit(WORDS).collect(Collectors.joining(" "));
        // By code point, so that an emoji at the limit isn't cut in half.
        return title.codePointCount(0, title.length()) <= LENGTH
                ? title
                : title.substring(0, title.offsetByCodePoints(0, LENGTH));
    }
}
