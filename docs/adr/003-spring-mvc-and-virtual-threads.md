# ADR 003: Spring MVC with virtual threads, not WebFlux

**Status:** accepted · 2026-12-15

## Context

Answers stream for up to minutes, and each open stream holds a request. With one platform thread per request, that doesn't scale. The two ways out are reactive code or virtual threads.

## Decision

Spring MVC on Java 25 with `spring.threads.virtual.enabled=true`. A blocked virtual thread costs little, so the code can stay plain: call, wait, return. Reactor appears only inside the Ollama adapter, where Spring AI's streaming API uses it.

## Consequences

- Stack traces, debuggers, transactions and JDBC work as usual.
- The number of threads no longer limits load, so something else must. The database pool limits queries, and the inference scheduler (Milestone 2) limits model calls.
- Cancelling a stream has to be written explicitly. Reactive code gets it from the subscription.

## Revisit if

Back-pressure across many concurrent streams becomes a real requirement.
