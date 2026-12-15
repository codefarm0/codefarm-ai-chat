# ADR 021: One answer at a time, with a short line

**Status:** accepted · 2026-12-15

## Context

There is one GPU. Two answers at once share it, so both are slow, and two different models may not fit in memory together. Ollama has a queue of its own, but it doesn't say how long it is, and a request waiting in it looks like a model that hangs.

## Decision

`InferenceScheduler` lets one answer run. Up to four wait, in order.

- A waiting answer is a normal generation with status `queued`. It tells the browser how many are ahead, and can be cancelled.
- When the line is full, a send is refused with `MODEL_BUSY`. Joining is the last step of the transaction, so the rollback removes the message and nothing is left half done.

## Consequences

- The line is in memory. After a restart it is empty, and its answers are marked `interrupted`.
- The line is shared by all users.
- Milestone 3 adds background work, such as titles, which runs only when nobody is waiting.

## Revisit if

The hardware can run two answers without slowing both, or there is more than one server.
