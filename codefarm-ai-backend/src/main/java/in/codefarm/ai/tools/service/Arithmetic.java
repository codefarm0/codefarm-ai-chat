package in.codefarm.ai.tools.service;

import java.math.BigDecimal;
import java.math.MathContext;
import java.math.RoundingMode;

/**
 * Evaluates + - * / % ^, parentheses and sqrt( ), with exact decimals. Its own small parser, so
 * that nothing a model writes is ever run as code.
 */
final class Arithmetic {

    private static final MathContext PRECISION = new MathContext(34, RoundingMode.HALF_EVEN);
    private static final int MAX_EXPONENT = 1000;

    private final String text;
    private int at;

    private Arithmetic(String text) {
        this.text = text;
    }

    /** @throws ToolFailure for anything it can't read or compute */
    static BigDecimal evaluate(String expression) {
        Arithmetic parser = new Arithmetic(expression.replace('×', '*').replace('÷', '/').replace(",", ""));
        BigDecimal value = parser.sum();
        parser.skipSpaces();
        if (parser.at < parser.text.length()) {
            throw new ToolFailure("Unexpected \"" + parser.text.charAt(parser.at) + "\" at position " + (parser.at + 1) + ".");
        }
        return value;
    }

    /** Without trailing zeros or an exponent, for example 7006652 or 0.125. */
    static String format(BigDecimal value) {
        BigDecimal plain = value.round(PRECISION).stripTrailingZeros();
        return plain.scale() < 0 ? plain.setScale(0).toPlainString() : plain.toPlainString();
    }

    private BigDecimal sum() {
        BigDecimal value = product();
        while (true) {
            if (take('+')) {
                value = value.add(product(), PRECISION);
            } else if (take('-')) {
                value = value.subtract(product(), PRECISION);
            } else {
                return value;
            }
        }
    }

    private BigDecimal product() {
        BigDecimal value = power();
        while (true) {
            if (take('*')) {
                value = value.multiply(power(), PRECISION);
            } else if (take('/')) {
                value = value.divide(nonZero(power()), PRECISION);
            } else if (take('%')) {
                value = value.remainder(nonZero(power()), PRECISION);
            } else {
                return value;
            }
        }
    }

    /** Right to left: 2^3^2 is 2^9. */
    private BigDecimal power() {
        BigDecimal base = unary();
        if (!take('^')) {
            return base;
        }
        BigDecimal exponent = power();
        if (exponent.stripTrailingZeros().scale() > 0 || exponent.abs().compareTo(BigDecimal.valueOf(MAX_EXPONENT)) > 0) {
            throw new ToolFailure("Powers need a whole exponent of at most " + MAX_EXPONENT + ".");
        }
        int n = exponent.intValueExact();
        return n >= 0 ? base.pow(n, PRECISION) : BigDecimal.ONE.divide(nonZero(base).pow(-n, PRECISION), PRECISION);
    }

    private BigDecimal unary() {
        if (take('-')) {
            return unary().negate();
        }
        if (take('+')) {
            return unary();
        }
        return atom();
    }

    private BigDecimal atom() {
        skipSpaces();
        if (text.startsWith("sqrt", at)) {
            at += 4;
            if (!take('(')) {
                throw new ToolFailure("Write sqrt with parentheses, for example sqrt(2).");
            }
            BigDecimal inner = sum();
            expect(')');
            if (inner.signum() < 0) {
                throw new ToolFailure("There is no square root of a negative number.");
            }
            return inner.sqrt(PRECISION);
        }
        if (take('(')) {
            BigDecimal inner = sum();
            expect(')');
            return inner;
        }
        int start = at;
        while (at < text.length() && (Character.isDigit(text.charAt(at)) || text.charAt(at) == '.')) {
            at++;
        }
        if (start == at) {
            throw new ToolFailure(at < text.length() ? "Unexpected \"" + text.charAt(at) + "\" at position " + (at + 1) + "." : "The expression ends too early.");
        }
        try {
            return new BigDecimal(text.substring(start, at));
        } catch (NumberFormatException e) {
            throw new ToolFailure("\"" + text.substring(start, at) + "\" isn't a number.");
        }
    }

    private static BigDecimal nonZero(BigDecimal value) {
        if (value.signum() == 0) {
            throw new ToolFailure("Division by zero.");
        }
        return value;
    }

    private void expect(char c) {
        if (!take(c)) {
            throw new ToolFailure("A \"" + c + "\" is missing.");
        }
    }

    private boolean take(char c) {
        skipSpaces();
        if (at < text.length() && text.charAt(at) == c) {
            at++;
            return true;
        }
        return false;
    }

    private void skipSpaces() {
        while (at < text.length() && Character.isWhitespace(text.charAt(at))) {
            at++;
        }
    }
}
