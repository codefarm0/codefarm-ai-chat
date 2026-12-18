package in.codefarm.ai.llm;

/**
 * About how many tokens a text has. Each kind of character has its own weight: four characters per
 * token is right for English, but four times too few for Hindi or for numbers.
 */
public final class TokenEstimate {

    private TokenEstimate() {}

    public static double units(String text) {
        double units = 0;
        boolean space = false;
        for (int i = 0; i < text.length(); i++) {
            char c = text.charAt(i);
            boolean wasSpace = space;
            space = c == ' ' || c == '\n' || c == '\t' || c == '\r';
            if (space) {
                // One space belongs to the next word. A line break or an indentation is a token of its own.
                units += wasSpace ? 0.1 : c == ' ' ? 0 : 0.5;
            } else if (c >= 'a' && c <= 'z') {
                units += 0.22;
            } else if (c >= 'A' && c <= 'Z') {
                units += 0.6;
            } else if (c >= '0' && c <= '9') {
                units += 1;
            } else if (c < 128) {
                units += 0.6;
            } else {
                units += 1.1;
            }
        }
        return units;
    }
}
