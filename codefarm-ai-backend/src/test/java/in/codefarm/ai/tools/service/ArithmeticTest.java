package in.codefarm.ai.tools.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

class ArithmeticTest {

    private static String eval(String expression) {
        return Arithmetic.format(Arithmetic.evaluate(expression));
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
        "1234 * 5678          | 7006652",
        "(17.5 * 4) / 3       | 23.33333333333333333333333333333333",
        "0.1 + 0.2            | 0.3",
        "2 ^ 3 ^ 2            | 512",
        "-2 ^ 2               | 4",
        "2 ^ -2               | 0.25",
        "10 % 4               | 2",
        "sqrt(2) * sqrt(2)    | 2",
        "1,000,000 / 8        | 125000",
        "3 × 4 ÷ 2            | 6",
        "  (1 + 2) * -(3 - 5) | 6",
    })
    void calculatesExactly(String expression, String result) {
        assertThat(eval(expression)).isEqualTo(result);
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
        "1 / 0              | Division by zero.",
        "2 ^ 0.5            | whole exponent",
        "2 ^ 5000           | whole exponent",
        "sqrt(-1)           | negative",
        "(1 + 2             | is missing",
        "1 +                | ends too early",
        "1 + x              | Unexpected \"x\"",
        "Runtime.exec(\"x\") | Unexpected \"R\"",
        "1.2.3              | isn't a number",
    })
    void refusesWithAReasonTheModelCanUse(String expression, String reason) {
        assertThatThrownBy(() -> eval(expression)).isInstanceOf(ToolFailure.class).hasMessageContaining(reason);
    }

    @Test
    void sqrtNeedsParentheses() {
        assertThatThrownBy(() -> eval("sqrt 4")).isInstanceOf(ToolFailure.class).hasMessageContaining("parentheses");
    }
}
