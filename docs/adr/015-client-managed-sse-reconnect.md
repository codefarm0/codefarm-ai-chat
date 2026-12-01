# ADR 015: Client-managed SSE reconnection with a `lastEventId` query parameter

**Status:** accepted · 2026-11-11

## Context

Answers stream over SSE and must survive dropped connections with no lost or repeated text. The plan relied on native `EventSource`, which reconnects by itself and sends a `Last-Event-ID` header.

In Milestone F0, a Playwright test showed the reconnect reaching the MSW mock without the header. Two probes against a plain Node server, with Chromium, isolated the cause:

| Setup | Header on reconnect |
|---|---|
| No service worker | `Last-Event-ID: 2` ✅ |
| Minimal pass-through service worker | missing ❌ (absent in the worker's `FetchEvent.request` and at the server) |

So behind any service worker, native resume silently replays from event 1. Separately, a new `EventSource` (for example after a page refresh) can't set headers at all.

## Decision

- The client handles reconnection: on `error` it closes the `EventSource` and reopens it with `?lastEventId=<last id>`, with backoff (250 ms to 10 s).
- The server accepts the `lastEventId` query parameter or the `Last-Event-ID` header. The header wins if both are present.
- The answer reducer ignores any event id it has already applied, so a replay can never duplicate text.

## Consequences

- Resume works the same with the mock, a future PWA service worker, and after a page refresh.
- The client code owns retry timing and can show a precise "Reconnecting…" state.
- The Spring Boot endpoint must read both forms. This is in the contract and covered by contract tests.

## Revisit if

Browsers start exposing `Last-Event-ID` to service workers, and page-refresh resume is no longer needed.
