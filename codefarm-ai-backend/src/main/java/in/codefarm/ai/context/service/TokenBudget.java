package in.codefarm.ai.context.service;

/** In tokens, for one model. {@code prompt} is the limit for everything that is sent. */
record TokenBudget(int window, int output, int prompt, int summary, int summarizeAt, int keepRecent) {}
