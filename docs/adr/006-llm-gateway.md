# ADR 006: One gateway to the model, built on Spring AI and Ollama's native API

**Status:** accepted · 2026-12-15

## Context

The rest of the application needs three things from a model: start an answer, receive its pieces, stop it. Spring AI and Ollama offer far more, and both change often.

## Options

1. Use Spring AI's `ChatClient` everywhere. Least code, but its types spread, and it runs tools by itself.
2. Write our own client for `/api/chat`. Full control, and our own parser to maintain.
3. Our own small interface, with Spring AI's `ChatModel` behind it.

## Decision

Option 3. `LLMGateway` has one method, which blocks and calls back with plain records. `OllamaGateway` is the only class that knows Spring AI or Reactor.

- **Every request carries the options from the catalog** (`num_ctx`, `num_predict`, `keep_alive`), and each generation records them. Ollama's defaults are too small, and it cuts long prompts without an error.
- **Stopping is a signal, not a thread interrupt.** Interrupting a virtual thread during a database call closes that connection, just when the partial answer must be saved.
- **Reactor Netty is required.** Ollama stops when the connection closes. With Java's own HTTP client, the fallback, a cancelled stream left it open.
- **Failures become three cases:** Ollama isn't there (`MODEL_UNAVAILABLE`), the model isn't installed (`MODEL_NOT_FOUND`), and everything else (`INTERNAL`). Each has a message that says what to do.

## Consequences

- Tests use a small server that speaks Ollama's protocol, so they cover the real adapter without Ollama.
- The application has Spring MVC and, for this one client, WebFlux on its classpath.
- Spring AI 2.0 belongs to Spring Boot 4.1. Upgrading one means upgrading both.

## Revisit if

Spring AI hides something we need, or a second runtime joins Ollama.
