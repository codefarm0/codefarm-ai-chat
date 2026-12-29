package in.codefarm.ai.memory.service;

import java.util.regex.Pattern;

/**
 * What a memory must not hold (plan section 14). Memories go into prompts of other chats, so a
 * password saved by mistake would travel. These are simple rules, and they err on the side of no.
 */
final class Sensitive {

    /** Words that come with a secret, and the shapes of common keys and card numbers. */
    private static final Pattern SECRET = Pattern.compile(
            "(?i)\\b(passwords?|passwd|passphrase|passcode|pin code|api[ _-]?keys?|access[ _-]?keys?|secret[ _-]?keys?"
                    + "|private[ _-]?keys?|tokens?\\s*(?:is|:|=)|otp)\\b"
                    + "|\\b(?:sk|pk|rk)-[A-Za-z0-9_-]{16,}|\\bgh[pousr]_[A-Za-z0-9]{20,}|\\bAKIA[0-9A-Z]{16}\\b"
                    + "|-----BEGIN [A-Z ]*PRIVATE KEY-----"
                    + "|\\b(?:\\d[ -]?){13,19}\\b");

    /** A long run of letters and digits mixed, which is how generated keys look. */
    private static final Pattern RANDOM = Pattern.compile("\\b(?=[A-Za-z0-9_\\-]*\\d)(?=[A-Za-z0-9_\\-]*[A-Za-z])[A-Za-z0-9_\\-]{32,}\\b");

    /**
     * Topics a suggestion never comes from (special categories of personal data). A user who wants
     * one kept can still add it by hand.
     */
    private static final Pattern PERSONAL = Pattern.compile(
            "(?i)\\b(diagnos\\w*|disease|illness|disorder|medication|medicine|therapy|therapist|pregnan\\w*|disabilit\\w*"
                    + "|depress\\w*|anxiety|cancer|diabet\\w*|hiv|religio\\w*|church|mosque|synagogue|pray\\w*"
                    + "|political|politics|vote[sd]?|voting|party member|sexual\\w*|gay|lesbian|bisexual|transgender"
                    + "|ethnic\\w*|race|salary|debt|criminal|arrest\\w*)\\b");

    private Sensitive() {}

    static boolean secret(String text) {
        return SECRET.matcher(text).find() || RANDOM.matcher(text).find();
    }

    /** For suggestions, which nobody asked for. */
    static boolean personal(String text) {
        return secret(text) || PERSONAL.matcher(text).find();
    }
}
