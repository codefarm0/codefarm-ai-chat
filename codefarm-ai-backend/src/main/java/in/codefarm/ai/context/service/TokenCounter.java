package in.codefarm.ai.context.service;

import in.codefarm.ai.llm.LLMMessage;

/**
 * Estimates tokens, because Java has no tokenizer that fits every local model. Each kind of character
 * has its own weight: four characters per token is right for English, but four times too few for Hindi
 * or for numbers. What is left is corrected with a ratio learned for each model.
 */
record TokenCounter(double ratio) {

    /** For a model without any answers yet. On the safe side for most text. */
    static final double START = 1.2;
    private static final double MIN = 0.9;
    private static final double MAX = 2.0;

    /** What the chat format adds. Measured: between 4 and 30 for a prompt, and up to 6 for a message. */
    static final double UNITS_PER_PROMPT = 30;
    static final double UNITS_PER_MESSAGE = 6;

    TokenCounter {
        ratio = clamp(ratio);
    }

    static double clamp(double ratio) {
        return Math.clamp(ratio, MIN, MAX);
    }

    int tokens(double units) {
        return (int) Math.ceil(units * ratio);
    }

    int tokens(String text) {
        return tokens(units(text));
    }

    static double units(LLMMessage message) {
        return UNITS_PER_MESSAGE + units(message.text());
    }

    static double units(String text) {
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

    /** Cuts the middle out of a text that is too long, because the beginning and the end say most. */
    String shorten(String text, int maxTokens) {
        String result = text;
        double share = 1;
        while (tokens(result) > maxTokens && share > 0.001) {
            share *= Math.min(0.95, 0.95 * maxTokens / tokens(result));
            int half = (int) (text.length() * share / 2);
            result = text.substring(0, half) + "\n[…]\n" + text.substring(text.length() - half);
        }
        return tokens(result) > maxTokens ? "" : result;
    }
}
