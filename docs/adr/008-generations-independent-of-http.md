# ADR 008: Answers don't depend on a connection, and streams can be resumed

**Status:** accepted · 2026-12-15

## Context

A local model can take a minute to answer. In that time people reload the page, switch chats or close the laptop. If the answer lived inside one HTTP response, each of those would lose it.

## Options

1. `POST` returns the answer as its own stream. Simple, but a dropped connection loses the answer.
2. WebSocket. Works both ways, which isn't needed, and reconnecting is up to us anyway.
3. `POST` starts the answer and returns at once. A separate SSE endpoint lets anyone follow it.

## Decision

Option 3.

- `POST /messages` saves the question, an empty answer and a `generations` row, commits, and returns 202.
- A virtual thread writes the answer, whether or not anybody is connected.
- Its events get numbers from 1 and stay in memory until five minutes after the end. A client sends the last number it saw, and gets what came after (ADR 015).
- The text is saved about once a second, and in full **before** the last event goes out, because clients then read the message over REST.
- At startup, every answer that was still active becomes `interrupted`.

The SSE endpoint is a loop that waits for the next event and writes it. It blocks, and on a virtual thread that costs almost nothing. It replaces `SseEmitter` with its callbacks and timeouts.

## Consequences

- Refreshing, two tabs and a lost connection all use the same path: replay, then follow.
- A crash loses at most about a second of text.
- Buffers are in one process. A second server instance would need a shared one.
- When the buffer is gone, the endpoint sends one final event and the client uses REST.

## Revisit if

The API runs as more than one instance.
