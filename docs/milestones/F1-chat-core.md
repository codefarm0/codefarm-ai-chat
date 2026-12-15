# Streaming Chat That Survives a Refresh: Building the Chat Core

*Milestone F1 of Codefarm AI: the real chat screen, answers that render smoothly at token speed, every failure state from the mockups, and a race condition that showed up once in 140 test runs.*

**Status:** done · 2026-12-01 · [Milestone tracker](../MILESTONES.md) · [ADR 016](../adr/016-stream-store-and-refresh-resume.md)

---

## Introduction

[F0](F0-web-foundation.md) settled the hard-to-change parts: the API contract, the SSE event stream, and a mock backend that behaves like the real one. Its UI was scaffolding: a test page and a "Stream lab" that printed raw events.

F1 replaces that scaffolding with the chat screen from the UX mockups:

- a **sidebar** with the conversation list, New chat and the runtime status,
- a **chat view** with user and assistant messages, and a composer whose Send becomes **Stop**,
- a **streaming store** that applies events once per animation frame,
- **safe Markdown** with syntax-highlighted code and no remote images,
- every state on the **System states** mockup: queued, Ollama down, reconnecting, interrupted, stopped, and too large,
- a mock that **survives a page refresh**, so "refresh mid-answer" is a real, tested scenario.

Everything still runs in the browser against the mock. No Java yet.

---

## The big picture

```mermaid
flowchart LR
    subgraph UI["React app"]
        direction TB
        Sidebar["Sidebar<br/>conversations, status"]
        Page["ChatPage<br/>thread + composer"]
        Answer["AssistantMessage<br/>useAnswer()"]
        MD["Markdown<br/>memoized blocks"]
    end
    subgraph State["State"]
        direction TB
        TQ[("TanStack Query<br/>REST: threads, lists")]
        Store[("Stream store<br/>Zustand, live answers")]
        SS[("sessionStorage<br/>answer snapshots")]
    end
    subgraph Net["Network"]
        direction TB
        REST["REST client"]
        SSE["subscribeToGeneration<br/>EventSource + reconnect"]
    end
    Mock["MSW mock<br/>saved to localStorage"]

    Page --> TQ --> REST --> Mock
    Page -- "send / retry" --> Store
    Store --> SSE --> Mock
    Store <--> SS
    Answer --> Store
    Answer --> TQ
    Answer --> MD

    classDef ui fill:#DBEAFE,stroke:#2563EB,color:#1E3A8A
    classDef state fill:#EDE9FE,stroke:#7C3AED,color:#4C1D95
    classDef net fill:#DCFCE7,stroke:#16A34A,color:#14532D
    classDef mock fill:#FEF3C7,stroke:#D97706,color:#78350F
    class Sidebar,Page,Answer,MD ui
    class TQ,Store,SS state
    class REST,SSE net
    class Mock mock
```

There are two sources of truth for an answer, and that is deliberate:

- **REST** (TanStack Query) holds what the server has stored: the thread, the conversation list, finished answers.
- **The stream store** (Zustand) holds answers that are arriving right now.

`useAnswer(message)` merges them. The live copy is shown while it has content. When a stream ends, the thread is refetched and the stored copy takes over. Both copies are built by the same reducer, `applyEvent`, so they always match.

---

## Step 1: A stream store that doesn't render per token

A local model produces about 23 tokens a second, and the simulator at 4× speed is faster still. Updating React state on every `content_delta` would re-parse the Markdown of the whole answer for each word.

The store queues events and applies them once per frame:

```mermaid
sequenceDiagram
    autonumber
    participant ES as EventSource
    participant Q as Queue
    participant RAF as requestAnimationFrame
    participant S as Store
    participant R as React

    ES->>Q: content_delta #41
    Q->>RAF: schedule flush (first event only)
    ES->>Q: content_delta #42
    ES->>Q: content_delta #43
    rect rgb(219, 234, 254)
        RAF->>S: flush: applyEvent × 3, one setState
        S->>R: one render
        S->>S: save snapshot to sessionStorage
    end
```

A unit test pushes 50 events and checks that the store updates exactly once, after one frame.

Streams belong to the app, not to a component. Open another conversation mid-answer and the first answer keeps streaming. Come back, and it is there.

### Rendering only what changed

Batching limits how often the answer renders. Block memoization limits what each render costs:

1. `splitBlocks()` cuts the Markdown at blank lines, but never inside a fenced code block.
2. Each block is a `memo` component keyed by position.
3. While streaming, only the **last** block's text changes, so every earlier paragraph, table and code block skips rendering.
4. A code block is highlighted by **Shiki** only when it is complete. While it is still arriving it is plain monospace, so it isn't re-highlighted per token. Shiki is loaded on demand and results are cached.

---

## Step 2: Markdown from a model is untrusted input

The plan's rule is that model output is untrusted. In practice:

| Risk | What the renderer does |
|---|---|
| Raw HTML (`<script>`, `<img onerror>`) | Not rendered. `react-markdown` escapes it, and there is no `rehype-raw` |
| Remote images | **Never loaded.** An image URL can track the reader or leak data in its query string. It is shown as "Image not loaded: *alt*", with a link the user can open on purpose |
| `javascript:` links | Dropped. Only `http(s)` and `mailto` links are rendered, opening in a new tab with `noopener noreferrer nofollow` |
| Code | Shiki escapes what it renders, so its HTML output is safe to insert |

The seeded "pgvector" conversation contains a remote image. A Playwright test opens it and asserts that the browser made **no request** to that host.

---

## Step 3: Every system state

The System states mockup lists six states. Each one says what happened and offers one next step.

```mermaid
stateDiagram-v2
    [*] --> Queued: 202 Accepted
    Queued --> Running: generation_started
    Running --> Reconnecting: connection drops
    Reconnecting --> Running: resumed with lastEventId
    Running --> AwaitingApproval: tool needs approval
    AwaitingApproval --> Running: approve / reject
    Running --> Completed
    Running --> Stopped: user pressed Stop
    Running --> Interrupted: server restarted
    Queued --> Failed: Ollama down
    Completed --> [*]
    Stopped --> Running: Regenerate (new sibling)
    Interrupted --> Running: Retry (new sibling)
    Failed --> Running: Retry (new sibling)

    classDef wait fill:#FEF3C7,stroke:#D97706,color:#78350F
    classDef live fill:#DBEAFE,stroke:#2563EB,color:#1E3A8A
    classDef ok fill:#DCFCE7,stroke:#16A34A,color:#14532D
    classDef bad fill:#FEE2E2,stroke:#DC2626,color:#7F1D1D
    class Queued,Reconnecting,AwaitingApproval wait
    class Running live
    class Completed ok
    class Stopped,Interrupted,Failed bad
```

| State | What the user sees | Next step |
|---|---|---|
| Queued | "Waiting for the model · 1 answer ahead" | Cancel |
| Ollama down | "Can't reach the model", the `ollama serve` command, and a red status in the sidebar | Retry |
| Reconnecting | Amber banner: "the answer keeps generating on the server" | Automatic |
| Interrupted | The partial text, and "stopped when the server restarted" | Retry |
| Stopped | The partial text and a Stopped badge | Regenerate |
| Too large | The message is rejected with `413` and stays in the composer with the server's explanation. Nothing is sent | Edit it |

### Retry needed a contract change

Retry must produce a new answer to the same question without duplicating the question. The plan already had the right endpoint, `POST /messages/{id}/regenerate`, scheduled for Milestone 4. Following the contract-first rule, F1 added it to `openapi.yaml` first, then regenerated the types, then implemented it in the mock, with contract tests for `202`, `400`, `404` and `409`.

Regenerate creates a **sibling** answer and makes it the active leaf. The failed answer isn't deleted. F2 will add the version switcher to reach it.

---

## Step 4: Surviving a page refresh

This is the most interesting part of the milestone. Two things are lost on refresh: the client's live answer, and in a browser mock, the "server" itself.

**On the client,** every flushed frame saves the answer (including `lastEventId`) to `sessionStorage`. After the reload, the page loads the thread, sees an assistant message still `streaming`, and calls `startStream()`. That restores the snapshot and reconnects with `?lastEventId=N`.

**In the mock,** the db and the event log of each running generation are saved to `localStorage` every 500 ms and on `pagehide`. On boot, each running scenario is **replayed**: it runs again with no delays and no emits until it has caught up with the saved log, then continues live. Scenarios are deterministic, so the continuation is exactly what the original run would have produced. That required one change: tool execution ids used to be random, and now come from `ctx.newId()`, derived from the generation id. Without it, an approval that was pending before the refresh would come back with a different id, and the Approve button would 409.

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser tab
    participant SS as sessionStorage
    participant M as Mock (MSW)
    participant LS as localStorage

    B->>M: GET /events
    M-->>B: events 1..57
    B->>SS: snapshot (lastEventId 57)
    M->>LS: db + event log 1..60
    Note over B,M: page.reload()
    rect rgb(254, 243, 199)
        M->>LS: load, replay scenario to event 60, continue live
        B->>M: GET /conversations/{id}/messages
        M-->>B: answer status: streaming
        B->>SS: restore snapshot (57)
    end
    rect rgb(220, 252, 231)
        B->>M: GET /events?lastEventId=57
        M-->>B: 58, 59, 60 (replayed), 61… (live)
        M-->>B: generation_completed
    end
```

The Playwright test checks the strongest property it can: after the reload, the live answer has **exactly** as many characters as the scripted text. The first sentence appears exactly once, and the first connection after the reload carries `lastEventId > 0`.

This test is also a ready-made acceptance test for Milestone 2, when the real Spring Boot server has to do the same thing.

---

## Step 5: The race that showed up once in 140 runs

All 20 browser tests passed. Running the suite repeatedly to look for flakiness found two failures in about 280 runs: Stop never appeared, and one refresh test didn't see the answer as running.

The cause was an ordinary race in the send flow for a **new** chat:

1. Create the conversation and navigate to `/c/{id}`.
2. The new page mounts and starts loading the thread, which is still empty.
3. The message is sent (`202`), and the send flow calls `fetchQuery(thread)` to load the new messages.
4. TanStack Query **dedupes** requests: step 3 reused the request from step 2, which started *before* the message existed.

The thread came back empty, so the page showed no answer and no Stop until the stream ended. It only happened when step 2's request was slower than the send, which mostly happened under load.

The fix is two lines: cancel the in-flight thread request, then fetch. After the fix, 320 repeated runs passed.

The lesson: **request deduplication is a cache feature, not a freshness guarantee.** When an action changes server state, make sure the read that follows starts after the write.

---

## How to run and test

You need Node 22+ and pnpm 10 (`corepack enable`).

```bash
pnpm install
pnpm dev                 # http://localhost:5173, mock API on
```

A short tour:

1. **Send** a starter question from the welcome screen. The chat moves to `/c/{id}`, the answer streams, and the chat appears under Today with a title.
2. **Stop** mid-answer. The partial text stays, with a Stopped badge and Regenerate.
3. **Refresh mid-answer.** Open the **Mock** pill, set Speed to *Slow*, send, and reload the page while it streams. The answer continues where it was.
4. **Dropped connection.** Pick *Connection drops mid-answer*: an amber Reconnecting banner, then the rest of the answer.
5. **Ollama down.** Tick *Ollama not running* and send. The sidebar status turns red and the answer shows the error. Untick it, then press Retry.
6. **Other states:** *Queued*, *Server restarts mid-answer*, *Message too large*, and *Tool needs approval*.
7. **Safe Markdown.** Open *pgvector: HNSW vs IVFFlat*: a table, a highlighted SQL block, and an image that isn't loaded.
8. **Reset.** Mock data is now saved in the browser. Use **Reset data** in the Mock panel to return to the seed.

Tests:

```bash
pnpm check               # types, 54 unit + contract tests
pnpm e2e                 # 10 Playwright journeys × desktop and Pixel 7 = 20
pnpm build               # production build; the mock stays in lazy chunks that are never loaded
```

| Layer | New in F1 |
|---|---|
| Unit | Block splitter, Markdown safety (no images, no raw HTML, no `javascript:`), stream store (frame batching, snapshot resume, stand-in terminal event), sidebar date groups |
| Contract | Regenerate (`202`, `400`, `404`, `409`), mock reload resumes a running answer, resumes an approval wait with the same execution id, marks a run with no saved log as interrupted |
| End to end | Boot and safe rendering, new chat, stop and regenerate, Ollama down and retry, interrupted and retry, reconnect, refresh mid-answer, queued, too large, approval |

### Where things live

```text
codefarm-ai-frontend/src/features/layout/         AppLayout (drawer on phones), Sidebar, RuntimeStatus
codefarm-ai-frontend/src/features/chat/           ChatPage, MessageList, AssistantMessage, Composer, notices
codefarm-ai-frontend/src/features/chat/markdown/  splitBlocks, Markdown, CodeBlock (Shiki)
codefarm-ai-frontend/src/stores/streams.ts        live answers: batching, snapshots, resume
codefarm-ai-frontend/src/stores/composer.ts       drafts, send errors, pending sends
codefarm-ai-frontend/src/mocks/persist.ts         mock save and restore
docs/adr/016-…                                    the decisions above
```

---

## Known limits

- **No version switcher yet.** Retry and Regenerate create sibling answers, but the earlier one is only reachable through the API until F2.
- **The model chip is display-only.** The picker, search, rename, keyboard shortcuts and mobile polish are F2.
- **Tools and citations are minimal.** A one-line tool status, a plain approval card and source chips keep those scenarios usable. The designed tool cards and citation previews are F3.
- **No duration for live reasoning.** The stream has no reasoning-duration field, so a live answer says "Reasoning". Seeded answers say "Thought for 6 seconds".
- **Block splitting re-runs on the whole text each frame.** It is cheap at current answer sizes. A list separated by blank lines becomes several lists.
- **The bundle is 596 kB (183 kB gzipped).** That is mostly `react-markdown` and the remark stack. Shiki and its grammars load on demand.
- **"Smooth" is checked by design, not by a benchmark.** The batching is unit-tested, but there is no frame-time measurement in CI.
- **The mock saves every 500 ms and on `pagehide`.** A browser crash, as opposed to a reload, can lose up to half a second of mock progress.
- **Still no ESLint.**

---

## Interview takeaways

### Concepts to know

- **Batching high-frequency updates:** queue incoming events and apply them once per `requestAnimationFrame`. The render rate is then bounded by the display, not by the producer.
- **Memoizing by stable chunks:** when only the tail of a document changes, split it into blocks and memoize each one, so the cost per update is the size of the tail, not the whole document.
- **Two sources of truth, one reducer:** live state (streaming) and stored state (REST) can coexist if the same pure function builds both and there's a clear rule for which one is shown.
- **Resumable streams:** sequential event ids, a server buffer, the client's last id saved across reloads, and a reducer that ignores ids it has already applied.
- **Deterministic replay:** to restore a process that can't be serialized (a running scenario), save its output log and re-run it until it catches up. Anything random, such as ids, must be derived deterministically.
- **Treat model output as untrusted:** no raw HTML, no automatic image loads, an allowlist of URL schemes.
- **Request deduplication vs. freshness:** a cache that dedupes in-flight requests can hand back a read that started before your write.

### Questions you might be asked

| Question | Short answer |
|---|---|
| How do you keep a token-by-token stream from freezing the UI? | Queue events, apply them once per animation frame, and memoize the finished Markdown blocks so only the last block re-renders. |
| Why not highlight code as it streams? | Highlighting is expensive and the block is incomplete. Show plain monospace until the block closes, then highlight once and cache. |
| How does a refresh mid-answer resume without duplicate text? | The client saves the answer and its last event id in `sessionStorage`. It reconnects with `?lastEventId=`, and the reducer drops any id it has already seen. |
| Why can't a remote image be rendered in an AI answer? | Fetching it leaks the reader's IP and can exfiltrate data in the URL (indirect prompt injection). Show a link instead. |
| How do you retry a failed answer without duplicating the question? | Regenerate: a new assistant sibling under the same user message, made the active leaf. The failed one stays in the tree. |
| What was the flaky test, and how did you find it? | It surfaced by running the suite repeatedly. A cache deduplicated a read that started before the write. The fix was to cancel the in-flight read and fetch again. |
| Where does stream state live, and why not in the component? | In an app-level store, so a stream keeps going when you switch conversation, just as the server keeps generating when the tab goes away. |

### Talking points

- "I made a page refresh a testable scenario by making the mock itself survive the refresh, with deterministic replay. The same test will check the real server in Milestone 2."
- "Contract first held up: Retry needed an endpoint planned for later, so it went into the OpenAPI file first, and the mock and its contract tests followed."
- "Running the suite 4× repeatedly turned up a real race that a single green run hid."

---

## Conclusion

F1 turns the F0 foundation into a chat app you can use. The streaming design from F0 held up: the same reducer builds the stored answer in the mock and the live answer in the UI, and the client-managed reconnect from ADR 015 is what makes refresh-resume a few lines instead of a redesign.

The most useful work was in the unhappy paths. A dropped connection, a dead model, a server restart, a too-large message and a page refresh each have a visible state and one clear next step, and each one has a browser test.

**Next: F2, Chat experience.** Search, rename, archive, delete and export. Edit and regenerate with a version switcher. The model picker and reasoning panel. Sign-in screens. Mobile polish and keyboard shortcuts.
