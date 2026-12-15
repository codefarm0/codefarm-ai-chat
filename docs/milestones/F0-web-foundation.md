# Building the Frontend Before the Backend: A Contract-First Foundation for a Local ChatGPT

*Milestone F0 of Codefarm AI: a typed API contract, a mock backend that behaves like the real one, and a streaming bug that only a browser test could find.*

**Status:** done · 2026-11-11 · [Milestone tracker](../MILESTONES.md)

---

## Introduction

Codefarm AI is a ChatGPT-style assistant I'm building locally to learn how these systems really work. It uses React on the front, Spring Boot with Spring AI on the back, and Ollama running models on my own machine.

The usual order is backend first, then a UI on top. I went the other way. The screens were already designed as UX mockups, and I wanted to settle the experience before writing any Java. The obvious risk is a UI built against made-up data that doesn't match what the backend later returns.

Milestone F0 removes that risk. Before a single chat screen exists, there is:

- an **API contract** that both sides must follow,
- **types generated** from that contract, so the frontend can't drift from it,
- a **mock backend in the browser** that streams answers the way the real server will, including the failure cases,
- **tests** that check every mocked response and event against the contract.

This post walks through how those pieces fit, the one real bug the tests caught, and how to run it yourself.

---

## The big picture

Everything runs in the browser. No Docker, Java or Ollama is needed yet. The app calls the API exactly as it will in production, but a service worker answers instead of Spring Boot.

```mermaid
flowchart LR
    subgraph Browser["🖥️ Browser"]
        direction LR
        UI["React app<br/>pages and components"]
        Client["Typed API client<br/>openapi-fetch"]
        Stream["Stream subscriber<br/>EventSource + reconnect"]
        Reducer["applyEvent()<br/>one answer reducer"]
        subgraph SW["Service worker (MSW)"]
            Handlers["Request handlers"]
            Engine["Generation simulator"]
            DB[("In-memory db")]
        end
    end
    Backend["☕ Spring Boot<br/>(Phase C)"]

    UI --> Client --> Handlers
    UI --> Stream --> Handlers
    Stream --> Reducer --> UI
    Handlers --> Engine --> DB
    Handlers --> DB
    Engine -. "same reducer" .-> Reducer
    Client -. "VITE_API_MOCK=false" .-> Backend

    classDef app fill:#DBEAFE,stroke:#2563EB,color:#1E3A8A
    classDef logic fill:#EDE9FE,stroke:#7C3AED,color:#4C1D95
    classDef mock fill:#FEF3C7,stroke:#D97706,color:#78350F
    classDef future fill:#F3F4F6,stroke:#9CA3AF,color:#374151,stroke-dasharray:5 5
    class UI,Client,Stream app
    class Reducer logic
    class Handlers,Engine,DB mock
    class Backend future
```

The blue boxes ship to production. The amber boxes exist only in development and are left out of the production build. The purple reducer is shared: the mock uses it to store finished answers, and the UI uses it to render live ones. Because one function builds every answer, the two can never disagree.

---

## Step 1: Contract first

The source of truth is one file, `docs/api/openapi.yaml` (OpenAPI 3.1). It covers:

- **Health:** is the runtime up, and is Ollama reachable.
- **Auth:** register, login, logout, current user.
- **Conversations:** list, create, rename, delete.
- **Messages:** read a thread, send a message.
- **Generations:** stream events, cancel.
- **Models:** what's installed, context sizes, which ones can "think".
- **Tool approvals:** approve or reject a tool call.

Errors use the RFC 9457 *problem details* format with a fixed list of codes, so the UI can react to `GENERATION_ACTIVE` or `CONTEXT_TOO_LARGE` instead of parsing messages.

From that file, everything else follows:

```mermaid
flowchart TD
    Spec["📄 openapi.yaml"]
    Gen["pnpm gen:api<br/>openapi-typescript"]
    Types["schema.gen.ts<br/>generated types"]
    Client["API client"]
    Mock["Mock handlers<br/>+ simulator"]
    Ajv["Contract tests<br/>ajv validation"]
    Java["Spring Boot<br/>(Phase C)"]

    Spec --> Gen --> Types
    Types --> Client
    Types --> Mock
    Spec --> Ajv
    Mock -- "every response and event" --> Ajv
    Java -. "same tests later" .-> Ajv

    classDef spec fill:#DCFCE7,stroke:#16A34A,color:#14532D
    classDef code fill:#DBEAFE,stroke:#2563EB,color:#1E3A8A
    classDef test fill:#FCE7F3,stroke:#DB2777,color:#831843
    classDef future fill:#F3F4F6,stroke:#9CA3AF,color:#374151,stroke-dasharray:5 5
    class Spec,Gen spec
    class Types,Client,Mock code
    class Ajv test
    class Java future
```

The rule is simple. API types are never written by hand. Change the YAML, regenerate, and let TypeScript point out everything that broke.

---

## Step 2: Designing the stream

A chat answer arrives as **Server-Sent Events (SSE)**. Sending a message doesn't return the answer. It returns `202 Accepted` with a generation id, and the client then opens a stream for that generation.

The contract defines 13 events, each with a `v: 1` version field so the format can evolve:

| Group | Events |
|---|---|
| Lifecycle | `generation_queued`, `generation_started` |
| Text | `thinking_delta` (reasoning), `content_delta` (the answer) |
| Tools | `tool_call_requested`, `tool_approval_required`, `tool_call_started`, `tool_call_completed` |
| Extras | `citation`, `usage` |
| Terminal | `generation_completed`, `generation_failed`, `generation_cancelled` |

Every generation ends with exactly one terminal event. Here is the life of one answer:

```mermaid
stateDiagram-v2
    [*] --> Queued: message sent (202)
    Queued --> Streaming: generation_started
    Streaming --> Streaming: thinking / content deltas
    Streaming --> AwaitingApproval: tool_approval_required
    AwaitingApproval --> Streaming: approved / rejected
    AwaitingApproval --> Streaming: expired after 60 s
    Streaming --> Completed: generation_completed
    Streaming --> Cancelled: user pressed Stop
    Streaming --> Failed: model error / limit
    Streaming --> Interrupted: server restarted
    Completed --> [*]
    Cancelled --> [*]
    Failed --> [*]
    Interrupted --> [*]

    classDef ok fill:#DCFCE7,stroke:#16A34A,color:#14532D
    classDef wait fill:#FEF3C7,stroke:#D97706,color:#78350F
    classDef bad fill:#FEE2E2,stroke:#DC2626,color:#7F1D1D
    classDef live fill:#DBEAFE,stroke:#2563EB,color:#1E3A8A
    class Queued,AwaitingApproval wait
    class Streaming live
    class Completed ok
    class Cancelled,Failed,Interrupted bad
```

Two design choices matter here.

**The generation doesn't depend on the connection.** On the server, the answer keeps being produced whether or not anyone is listening. Every event gets a sequential id and is buffered. If the connection drops, the client reconnects and asks for "everything after id N". This is what lets a long answer survive a flaky network, or a closed laptop lid.

**The reducer ignores repeats.** `applyEvent(state, event)` keeps the last applied id and skips any event at or below it. Even if the server replays too much, the text can never appear twice.

---

## Step 3: A mock that behaves like a server

The mock isn't a set of canned JSON files. It's a small backend running inside a service worker ([MSW](https://mswjs.io/)):

- **An in-memory database** with a signed-in user, four models (one with reasoning, one with a small context window) and five seeded conversations. One of them has two versions of an answer, for the branching UI later.
- **A generation simulator** that runs each answer on its own timer, buffers events, supports cancel, waits for tool approvals in real time, and can drop every open connection on command.
- **Handlers** that enforce the same rules the backend will: sending the same message twice is safe (idempotent `clientMessageId`), a second send while one is running returns `409`, and an oversized message returns `413` before anything is sent.

To make the hard cases easy to try, a **Mock** button in the corner of the app picks what the next answer does:

| Scenario | What it shows |
|---|---|
| `normal` | A plain streamed answer |
| `reasoning` | Thinking text before the answer |
| `queued` | Waiting in line before starting |
| `slow_first_token` | A long pause before the first word |
| `tools` | Web search with citations |
| `approval` | A tool that waits for Approve or Reject, expiring after 60 s |
| `drop_connection` | The stream dies mid-answer and must resume |
| `interrupted` | The server "restarts" mid-answer |
| `model_unavailable` | The model can't be loaded |
| `length` | The answer hits the output limit |
| `context_too_large` | The message is rejected before sending |

The panel also has a speed control (0.25×, 1×, 3×) and an **Ollama not running** switch.

---

## Step 4: The bug only a browser could find

The plan relied on the browser's native `EventSource`. When a connection drops, it reconnects by itself and sends a `Last-Event-ID` header, so the server knows where to resume. That's the textbook approach.

The Playwright reconnect test failed. The mock received the reconnect, but with no `Last-Event-ID`, so it replayed the answer from the start. The reducer hid the duplicates, but the resume wasn't really working.

To find out who was at fault, I wrote two tiny probes against a plain Node server in Chromium:

| Setup | Header on reconnect |
|---|---|
| No service worker | `Last-Event-ID: 2` ✅ |
| A pass-through service worker that does nothing | missing ❌ |

So the cause isn't MSW or my code. **Chromium doesn't pass `Last-Event-ID` through a service worker** on an automatic reconnect. Any future PWA service worker would hit the same problem. And a fresh `EventSource`, for example after a page refresh, can't set headers at all.

The fix is for the client to own reconnection:

```mermaid
sequenceDiagram
    autonumber
    participant UI as React app
    participant S as Stream subscriber
    participant API as Server (mock or Spring)
    participant G as Generation

    UI->>API: POST /conversations/{id}/messages
    API-->>UI: 202 Accepted (generationId)
    API->>G: start
    S->>API: GET /generations/{id}/events
    rect rgb(219, 234, 254)
        G-->>S: id 1..N events
        S->>UI: applyEvent() → render
    end
    rect rgb(254, 226, 226)
        Note over S,API: connection drops
        S->>S: close EventSource, wait 250 ms → 1 s → 2 s → 5 s → 10 s
        Note over G: keeps generating and buffering
    end
    rect rgb(220, 252, 231)
        S->>API: GET /generations/{id}/events?lastEventId=N
        API-->>S: replay N+1.. then live events
        S->>UI: applyEvent() skips ids ≤ N
        G-->>S: generation_completed
        S->>S: close for good
    end
```

The server accepts either the `lastEventId` query parameter or the `Last-Event-ID` header, and the header wins if both are present. The contract, the plan and [ADR 015](../adr/015-client-managed-sse-reconnect.md) record this, so the Spring Boot endpoint has to support both. A nice side effect: the UI knows exactly when it's reconnecting, so it can show an honest "Reconnecting…" state.

---

## Step 5: Tests that guard the contract

| Layer | Tool | What it covers |
|---|---|---|
| Unit | Vitest | SSE parser, answer reducer, home page rendering |
| Contract | Vitest + ajv | Every scenario's events and every REST response validated against `openapi.yaml`. Resume by header and by query, dropped connections, cancel, approve, reject, expire, idempotency, `409`, `413`, Ollama down |
| End to end | Playwright, desktop and Pixel 7 | Boot, stream, reconnect with no duplicate event ids, Stop keeps the partial text, Ollama down |

That's 33 unit and contract tests and 10 browser tests, all passing. When the backend exists, the same contract tests will run against it.

---

## Try it yourself

You need **Node 22+** and **pnpm 10** (`corepack enable`). Nothing else.

```bash
pnpm install
pnpm dev                 # http://localhost:5173, mock API on
```

A short tour:

1. **Home page.** The runtime status is up, and the user, five conversations and four models are listed, all from the mock.
2. **Stream lab.** Send a message. The answer streams on the left and the raw events appear on the right.
3. **Dropped connection.** Open **Mock**, pick `drop_connection`, and send again. The stream pauses, reconnects with `?lastEventId=`, and continues with no repeated text.
4. **Approval.** Pick `approval` and press Approve or Reject.
5. **Stop.** Press Stop mid-answer. The partial text is kept.
6. **Ollama down.** Tick **Ollama not running** and send.
7. **Dark mode.** Switch the theme on the home page.

Run the tests:

```bash
pnpm check               # regenerate types, typecheck, unit + contract tests
pnpm e2e                 # Playwright (first run: pnpm --filter codefarm-ai-frontend exec playwright install chromium)
pnpm build               # production build, mock left out
```

Change the API:

1. Edit `docs/api/openapi.yaml`.
2. Run `pnpm gen:api`.
3. Fix the mock in `codefarm-ai-frontend/src/mocks/` until `pnpm check` passes.

### Where things live

```text
docs/api/openapi.yaml             the contract
codefarm-ai-frontend/src/api/     client, SSE parser, reducer, stream subscriber, generated types
codefarm-ai-frontend/src/mocks/   in-memory db, simulator, scenarios, handlers, Mock panel
codefarm-ai-frontend/src/styles/  design tokens, light and dark
codefarm-ai-frontend/e2e/         Playwright tests
docs/adr/014, 015                 the two decisions made in this milestone
```

---

## Known limits

- **A refresh resets the mock.** Its data lives in memory. F1 will save it, so resuming after a refresh mid-answer can be tested.
- **Real-backend mode is untested.** `VITE_API_MOCK=false` sends requests to Spring Boot on port 8080, which doesn't exist until Milestone 0.
- **TypeScript is pinned to 5.9.** Version 7 isn't supported yet by the type generator or the linter.
- **Not set up yet:** ESLint. Only one shadcn component (Button) exists. The rest arrive as screens need them.
- **The pages are temporary.** The home page and Stream lab are scaffolding for F1.

---

## Interview takeaways

### Concepts to know

- **Contract-first API design:** the OpenAPI spec is written first and both sides are generated from or tested against it. This turns integration bugs into compile errors and failing tests.
- **SSE vs WebSockets:** SSE is one-way (server to client) over plain HTTP, with built-in event ids and reconnection. That's a natural fit for streaming tokens. WebSockets are two-way and need their own protocol for resume.
- **Decoupling work from the connection:** the generation runs and buffers events on its own, and the HTTP stream is just a viewer. Disconnects then cost nothing.
- **Idempotency:** a client-generated `clientMessageId` makes "send" safe to retry. The same id returns the same result instead of a second message.
- **At-least-once delivery + dedupe = effectively once:** the server may replay events, and the client drops ids it has already applied.
- **Exponential backoff:** retry delays grow (250 ms to 10 s) so a struggling server isn't hammered by reconnects.
- **Problem details (RFC 9457):** a standard error shape with a machine-readable code, so the UI branches on `CONTEXT_TOO_LARGE`, not on message text.
- **Service-worker API mocking (MSW):** intercepts real network requests, so the app code is identical with or without the mock.

### Questions you might be asked

| Question | Short answer |
|---|---|
| How do you stream an LLM answer to a browser? | `POST` returns `202` with a generation id, then the client opens an SSE stream of typed events with sequential ids. |
| What happens if the connection drops mid-answer? | The server keeps generating and buffering. The client reconnects with the last id it saw and gets only the missing events. |
| How do you avoid duplicate text on resume? | A reducer tracks the last applied event id and ignores anything at or below it. |
| Why not rely on `EventSource`'s automatic reconnect? | Chromium drops `Last-Event-ID` behind a service worker, and a new `EventSource` can't set headers. A `?lastEventId=` parameter works everywhere. |
| How do you keep a mock from drifting from the real backend? | Generate types from one spec, and validate every mocked response and event against that spec in tests. Run the same tests on the backend later. |
| How do you stop a user double-sending? | An idempotency key on the request, plus `409` while a generation is already running. |
| Why version event payloads (`v: 1`)? | So the format can change without breaking older clients mid-stream. |
| How would you test streaming failures? | A simulator with named scenarios (dropped connection, restart, model down, limits) driven from unit, contract and browser tests. |

### Talking points

- "I found a real browser quirk with a test, isolated it with a two-probe experiment, and recorded the decision in an ADR." This shows debugging method, not just the fix.
- Frontend-first is a trade-off: faster UX feedback, at the cost of maintaining a mock. The contract tests are what make it safe.

---

## Conclusion

F0 has no chat screen yet, but it settles the parts that are hardest to change later: the shape of the API, how an answer streams, and how it survives a bad connection. The frontend can now be built screen by screen against a backend that streams, queues, fails and reconnects the way the real one will. When Spring Boot arrives, its job is clear: pass the same contract tests.

The biggest lesson came from the reconnect test. A standard browser feature behaved differently once a service worker was involved, and only a real-browser test caught it. Because it surfaced now, the fix is a small client change plus one query parameter, not a production mystery.

**Next: F1, Chat core.** The real chat screen, with the sidebar, messages, composer, Markdown and code rendering, every system state from the mockups, and a mock that survives a page refresh.
