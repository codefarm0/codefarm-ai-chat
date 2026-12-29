package in.codefarm.ai.context.service;

import in.codefarm.ai.llm.Model;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * Shares of a model's context window, so that they fit models of any size.
 *
 * @param safetyMargin kept free, because token counts are estimates
 * @param summary the most a summary may take
 * @param summarizeAt a summary is written once the messages without one take this share of the prompt
 * @param keepRecent how much of the newest messages that summary leaves alone
 * @param passages the most that passages from files may take
 * @param maxPassages how many the search returns at most
 * @param attachedPassages how many come from files sent with the question, before the others
 * @param memories the most that memories may take. With custom instructions, the plan gives them 6%.
 * @param maxMemories how many are used at most, however short
 */
@ConfigurationProperties("codefarm.context")
record ContextProperties(
        @DefaultValue("0.03") double safetyMargin,
        @DefaultValue("0.1") double summary,
        @DefaultValue("0.5") double summarizeAt,
        @DefaultValue("0.25") double keepRecent,
        @DefaultValue("0.25") double passages,
        @DefaultValue("8") int maxPassages,
        @DefaultValue("4") int attachedPassages,
        @DefaultValue("0.03") double memories,
        @DefaultValue("5") int maxMemories) {

    TokenBudget budgetFor(Model model) {
        int window = model.contextWindow();
        int prompt = window - model.maxOutputTokens() - (int) (window * safetyMargin);
        return new TokenBudget(window, model.maxOutputTokens(), prompt,
                (int) (window * summary), (int) (prompt * summarizeAt), (int) (prompt * keepRecent), (int) (window * passages),
                (int) (window * memories));
    }
}
