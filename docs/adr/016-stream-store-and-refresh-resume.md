# ADR 016: An app-level stream store, frame batching, and resume after a page refresh

**Status:** accepted · 2026-12-01

## Context

Milestone F1 renders streamed answers in the real chat screen. Three requirements shape the client:

- A long answer must stay smooth. The simulator (and later Ollama) can deliver a token every few milliseconds, and a React update per token re-parses Markdown far more often than the screen can show it.
- Refreshing mid-answer must resume with no lost or repeated text (plan section 20, F1 acceptance).
- Retry after a failed, stopped or interrupted answer needs a server action. The plan defines `POST /messages/{id}/regenerate` for Milestone 4, but F1 needs Retry now.

## Decision

- **One Zustand store owns live answers**, keyed by generation id. Subscriptions belong to the app, not to a component, so switching conversation doesn't stop a stream. The store folds events with the shared `applyEvent` reducer.
- **Frame batching:** events are queued and applied once per `requestAnimationFrame`, so there is at most one store update per frame.
- **Block memoization:** Markdown is split into top-level blocks (never inside a code fence). Each block is a memoized component, so only the last block re-renders while streaming. Shiki highlights a code block only once that block is complete.
- **Refresh resume:** each frame's `AnswerState` is saved to `sessionStorage`. After a refresh the store restores it and reconnects with `?lastEventId=` (ADR 015). With no snapshot, the server replays from event 1. The reducer drops ids it has seen, so either path gives the exact text.
- **The mock survives a refresh too:** it saves its db and the event log of running generations to `localStorage`. On load it replays each running scenario without delays until it catches up, then continues live. Tool execution ids come from `ctx.newId()`, derived from the generation id, so a replayed run matches the original.
- **Regenerate joins the contract now.** `POST /messages/{messageId}/regenerate` creates a sibling answer and makes it the active leaf. F1 uses it for Retry, and F2 adds the version switcher.

## Consequences

- Rendering cost is bounded by the frame rate, not the token rate.
- A refresh-resume test runs against the mock in Playwright, so the Spring Boot implementation in Milestone 2 has a ready acceptance test.
- The live copy and the REST copy of an answer can both exist. Rule: the live copy is shown while it has content, and the REST copy otherwise. When a stream ends, the thread is refetched.
- The client remembers at most one snapshot per running generation in `sessionStorage`. It is removed when the stream ends.

## Revisit if

Answers grow so long that re-splitting the whole text per frame shows up in profiles (then split incrementally), or if a server-side "resume token" replaces event ids.
