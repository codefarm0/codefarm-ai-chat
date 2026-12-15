# From Mock to Memory: Accounts, Chats and a Stream That Survives Refresh

*Milestone 1 of Codefarm AI: real sign-in, chats stored as a tree in Postgres, and a stubbed reply that goes through the same pipeline a real model will use.*

**Status:** done · 2026-12-15 · [Milestone tracker](../MILESTONES.md) · ADRs [008](../adr/008-generations-independent-of-http.md), [009](../adr/009-message-tree.md), [011](../adr/011-session-cookies.md)

---

## Introduction

After [Milestone 0](M0-foundation.md) the backend had one endpoint. Now you can create an account, send a message, watch the reply arrive word by word, close the browser, and find everything again tomorrow.

The reply itself is fake, and says so. Everything around it is real. That is deliberate: saving, streaming, resuming and recovering are hard enough to get right without a language model in the middle.

---

## The big picture

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser
    participant S as SendMessageService
    participant DB as Postgres
    participant R as GenerationRunner<br/>(virtual thread)
    participant E as Event buffer

    rect rgb(219, 234, 254)
    B->>S: POST message
    S->>DB: lock chat, save question,<br/>empty answer, generation
    S-->>B: 202 with ids
    end
    rect rgb(220, 252, 231)
    S->>R: start, after the commit
    R->>E: events 1, 2, 3 ...
    R->>DB: save the text about once a second
    end
    rect rgb(254, 243, 199)
    B->>E: GET events
    E-->>B: 1 to 20
    Note over B: page refresh
    B->>E: GET events?lastEventId=20
    E-->>B: 21 to the end
    end
```

The browser never waits for the answer inside the `POST`. The answer is written whether or not anybody is watching.

---

## Four modules

```mermaid
flowchart LR
    A["assistant<br/>generations, streams"] --> C["conversation<br/>chats, message tree"]
    A --> L["llm<br/>catalog, gateway"]
    A --> I["identity<br/>accounts, sessions"]
    C --> L
    C --> I
    L -. "fake until Milestone 2" .- F["llm.fake"]

    classDef top fill:#DBEAFE,stroke:#2563EB,color:#1E3A8A
    classDef mid fill:#DCFCE7,stroke:#16A34A,color:#14532D
    classDef base fill:#FEF3C7,stroke:#D97706,color:#78350F
    classDef fake fill:#EDE9FE,stroke:#7C3AED,color:#4C1D95
    class A top
    class C mid
    class L,I base
    class F fake
```

Arrows go one way only, and `ArchitectureTest` fails if that changes. `assistant` can change a chat only through the `Conversations` interface.

Asking "is this chat busy?" could have created a cycle, because generations belong to `assistant`. But the active leaf of a busy chat is always the unfinished answer, so `conversation` can tell from its own tables.

---

## Chats are trees

```mermaid
flowchart TB
    Q1["One"] --> A1["Answer"]
    A1 --> Q2["Two"] --> A2["Answer"]
    A1 --> Q3["Other two"] --> A3["Answer<br/><b>active leaf</b>"]

    classDef active fill:#DCFCE7,stroke:#16A34A,color:#14532D
    classDef other fill:#F3F4F6,stroke:#9CA3AF,color:#374151
    class Q1,A1,Q3,A3 active
    class Q2,A2 other
```

A message knows only its parent. The chat knows which leaf is shown. One recursive query walks up from there, and the same query collects each message's versions. Editing and regenerating will be new children of an existing parent, and nothing is ever overwritten.

---

## Sending a message, safely

A lot can go wrong in one small `POST`:

| Problem | What protects you |
|---|---|
| A double click, or a retry after a timeout | The client's own message id. The second request gets the first result |
| Two requests at the same moment | The chat's row is locked until the first has finished |
| A second question during an answer | `GENERATION_ACTIVE`, plus a unique index in the database |
| A crash after saving and before answering | At the next start, the answer becomes `interrupted` |
| A message too long for the model | `CONTEXT_TOO_LARGE`, and nothing is saved |

The order matters at both ends. The answer starts **after** the commit, or its thread might not find the rows. The last event goes out **after** the final save, or a client might read an unfinished message.

---

## Sign-in

Sessions, not tokens: the cookie can't be read by scripts, signing out works immediately, and the browser's `EventSource` sends it by itself. Sessions are rows in Postgres, so restarting the server signs nobody out.

Every query on user data filters by `user_id`. One test walks over **every** endpoint that has an id in its path, calls it as a different user, and expects a 404. New endpoints are covered without anyone having to remember.

---

## Finding out whether the tests work

We broke five rules on purpose. Each was caught:

| Broken on purpose | Caught by |
|---|---|
| No owner check when reading an answer | another user could read it |
| No lock on the chat | eight simultaneous sends |
| Last event sent before saving | streaming and usage tests |
| Reasoning sent back to the model | history tests |
| Old session kept at sign-in | session replacement test |

We also killed the running server in the middle of an answer. After the restart the user was still signed in, the partial text was there, marked as interrupted, and the chat accepted the next message.

Using the real app found something no test had: when **Stop** failed, the app said nothing. It now explains.

---

## How to run and test

```bash
pnpm infra:up            # Postgres
pnpm api:dev             # Spring Boot on :8090. The new tables are created by themselves
pnpm dev:hybrid          # second terminal: http://localhost:5173
```

Try this:

1. Choose **Create account** and register. The password needs 12 characters.
2. Send a message. The reply says it is stubbed.
3. Send another, and refresh while it is being written. It continues.
4. Restart `pnpm api:dev`, then reload. You are still signed in and the chat is there.
5. Open a private window, register someone else, and paste the first chat's address. *This chat doesn't exist.*

```bash
pnpm api:test            # 54 backend tests, with a real Postgres in Docker
pnpm check               # 172 web unit + contract tests
pnpm e2e                 # 140 browser runs on the mock, plus 4 skipped by design
pnpm e2e:real            # 12 browser runs on Spring Boot, with its own empty database
```

`pnpm e2e` reuses whatever runs on port 5173, so stop `dev:hybrid` first. `pnpm e2e:real` has its own ports and never touches your data.

### Where things live

```text
codefarm-ai-backend/src/main/resources/db/migration/   V2 accounts, V3 models, V4 chats, V5 generations
codefarm-ai-backend/src/main/java/in/codefarm/ai/
  identity/                                            accounts, sessions, SecurityConfiguration
  conversation/                                        chats, message tree, Conversations interface
  assistant/                                           sending, GenerationRunner, GenerationStream, SSE
  llm/                                                 ModelCatalog, LLMGateway, fake/
codefarm-ai-frontend/e2e-real/                         browser tests against Spring Boot
```

---

## Known limits

- **Replies are stubbed** until Milestone 2.
- **Some buttons answer with an error**, because their endpoints come later: Stop, Retry and Regenerate (2), rename, archive, delete, search and export (3), editing, thumbs and changing the model or name (4).
- **Projects, files, assistants, memories and settings are still the mock's**, and are shared by every account in the same browser. A real chat can't use them yet.
- **Temporary chats aren't deleted after 24 hours yet** (Milestone 4).
- **A crash can lose about the last second** of an answer.
- **Sign-in attempts aren't limited.** The API listens on this machine only.

---

## Interview takeaways

### Concepts to know

- **Idempotency key:** the client names the request, so repeating it is harmless.
- **Pessimistic lock:** the database makes concurrent writers take turns.
- **Adjacency list and recursive CTE:** a tree in one table, read in one query.
- **Keyset pagination:** "after this row" instead of "skip 60", so nothing is missed or shown twice.
- **Replayable stream:** numbered events, a buffer, and a client that remembers its position.
- **Session fixation and CSRF:** why sign-in starts a new session, and why cookies need a second proof.

### Questions you might be asked

| Question | Short answer |
|---|---|
| How does a refresh not lose the answer? | The answer doesn't belong to the connection. The client reconnects with the last event number it saw. |
| Why start the work after the commit? | Another thread can't see uncommitted rows, and a rollback would leave it running for nothing. |
| Session or JWT? | One browser client on the same origin: a session ends immediately and scripts can't read it. |
| Why 404 and not 403 for someone else's chat? | 403 would confirm that it exists. |
| Isn't it bad to block a thread per stream? | With platform threads, yes. A waiting virtual thread costs almost nothing, and the code is a plain loop. |
| Why lock when there is a unique index? | The lock gives the second request the right answer. The index guarantees the rule if the code is wrong. |

### Talking points

- "I built the whole pipeline around a fake model first. When the real one comes, only one class is new."
- "One test calls every endpoint as the wrong user, including endpoints that don't exist yet."
- "I killed the server in mid-sentence to see what a user would find."

---

## Conclusion

The app now remembers. Accounts are separate, chats survive restarts, and an answer survives a refresh. The model is the only thing missing.

**Next: Milestone 2, Streaming assistant.** Ollama replaces the fake, Stop and Retry work, and a scheduler keeps one answer at a time on the GPU.
