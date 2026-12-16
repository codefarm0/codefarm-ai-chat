# ADR 024: The context engine estimates, summarizes and records

**Status:** accepted · 2026-12-17 · replaces the 80% rule for `truncation` in ADR 018

## Context

A local model has a fixed window, and Ollama cuts a prompt that doesn't fit without an error. Java has no tokenizer that matches every model. We measured Ollama 0.40.16 with four models:

- Four characters per token is right for English, but up to four times too low for numbers, Hindi and Chinese.
- A chat that is too long loses its oldest messages, and the count ends up just below the window.
- A single message that is too long loses its middle, and the count is half of the window, plus 2.

## Decision

- **Weighted estimate, then calibration.** Each kind of character has its own weight. A ratio per model is learned from `prompt_eval_count`. It rises fast and falls slowly, because too low an estimate loses text and too high a one only wastes room. 3% of the window stays free.
- **The prompt is built when the answer gets the model**, not when the message arrives, because building it may need the model.
- **The whole chat if it fits.** Otherwise the summary that covers least and still makes it fit.
- **Summaries belong to a message.** One is valid on every branch that contains the last message it covers.
- **Written ahead.** A background job starts once the messages without a summary fill half of the prompt. If it wasn't quick enough, the answer waits for the summary. If that fails, the oldest messages are left out, with a warning in the log.
- **Long messages are shortened before summarizing**, keeping their beginning and end. Otherwise a pasted document outweighs what the user said, and the model needs minutes to read it.
- **Truncation is suspected** when Ollama counts more than we allow for a prompt, or half of the window although more was sent.
- **Prompts are versioned files**, and each answer records its version and a manifest with counts, never content.

## Consequences

- A summary loses details, and small models lose more.
- A new summary changes the start of the prompt, so Ollama has to read it all again once.
- A model that stays silent gets 5 minutes instead of 2, because reading a nearly full window took longer than 2 on the development machine.
- A prompt that was cut down to some other size goes unnoticed. The budget and the margin make that unlikely.

## Revisit if

Ollama offers an endpoint that counts tokens, or it refuses prompts that are too long.
