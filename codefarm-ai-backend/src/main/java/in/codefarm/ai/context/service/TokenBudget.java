package in.codefarm.ai.context.service;

/**
 * In tokens, for one model. {@code prompt} is the limit for everything that is sent.
 *
 * @param passages the most that passages from files may take
 * @param memories the most that memories may take
 */
record TokenBudget(int window, int output, int prompt, int summary, int summarizeAt, int keepRecent, int passages, int memories) {}
