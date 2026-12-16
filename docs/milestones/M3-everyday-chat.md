# The Small Things: A Job Queue, Search, and Chats That Name Themselves

*Milestone 3 of Codefarm AI: background work in one Postgres table, search inside every message, and a title that never makes you wait.*

**Status:** done · 2026-12-15 · [Milestone tracker](../MILESTONES.md) · ADRs [010](../adr/010-postgres-job-queue.md), [022](../adr/022-chat-search.md)

---

## Introduction

After [Milestone 2](M2-streaming-assistant.md) the app could answer, but not tidy up. Now chats can be renamed, archived, restored, deleted, exported and searched, and they name themselves.

The title is the interesting part. It needs the same model as the answers, on the same GPU, and nobody asked for it. So it must wait, give way, survive a crash, and fail without anybody noticing.

---

## A title that gives way

```mermaid
sequenceDiagram
    participant R as GenerationRunner
    participant DB as Postgres
    participant W as JobWorker
    participant S as InferenceScheduler
    participant O as Ollama

    rect rgb(220, 252, 231)
    R->>DB: save answer + job, one transaction
    end
    rect rgb(219, 234, 254)
    W->>DB: claim the next job (SKIP LOCKED)
    W->>S: is the model idle?
    S->>O: write a title
    end
    rect rgb(254, 243, 199)
    Note over S,O: a question arrives: the title is cancelled
    W->>DB: postpone, no attempt used
    end
    rect rgb(220, 252, 231)
    W->>O: later, again
    W->>DB: save title, delete job
    end
```

Until then the chat carries the first words of its first message. Three rules keep the title harmless:

1. **Answers come first.** A new question cancels a title that is being written.
2. **The same model, with the same context size.** Anything else would make Ollama load a model again, and slow the next answer.
3. **Your own name wins.** The update only touches chats that still have their provisional title, even if you rename one while the model is thinking.

---

## A queue in one table

```mermaid
stateDiagram-v2
    [*] --> QUEUED
    QUEUED --> RUNNING: claimed, attempt + 1
    RUNNING --> [*]: done, row deleted
    RUNNING --> QUEUED: failed, wait longer
    RUNNING --> QUEUED: postponed, attempt given back
    RUNNING --> RUNNING: crash, claimed again after 5 minutes
    RUNNING --> FAILED: fifth failure

    classDef wait fill:#FEF3C7,stroke:#D97706,color:#78350F
    classDef run fill:#DBEAFE,stroke:#2563EB,color:#1E3A8A
    classDef bad fill:#FEE2E2,stroke:#DC2626,color:#7F1D1D
    class QUEUED wait
    class RUNNING run
    class FAILED bad
```

The heart of it is one statement:

```sql
UPDATE jobs SET status = 'RUNNING', locked_at = now(), attempts = attempts + 1
WHERE id = (SELECT id FROM jobs WHERE ... ORDER BY run_after LIMIT 1
            FOR UPDATE SKIP LOCKED)
RETURNING *
```

`SKIP LOCKED` steps over rows that another worker is taking right now. Without it, workers would queue up behind each other.

What about a worker that is merely slow, and comes back after its job was given to someone else? Each claim raises `attempts`, and a worker may change a job only while that number is still its own.

---

## Search

| You type | It finds | Why |
|---|---|---|
| `rebal` | rebalancing | every word is a prefix |
| `instance` | group.instance.id | signs separate words |
| `kafka notes` | a title with one word, a message with the other | words may be spread over the chat |
| `balancing` | nothing | only the start of a word counts |

The first version split text at everything that wasn't a letter or digit. A test with a Hindi word failed: Hindi joins letters with signs, so words fell apart. Now only ASCII signs separate.

---

## Delete means delete

Deleting a chat removes its messages and stops its answer. The conversation module can't call the assistant module, which depends on it, so it announces `ConversationDeleted` and the assistant listens. The event is handled after the commit, so a delete that fails stops nothing.

---

## What only the real models showed

All tests were green, and DeepSeek R1 still never produced a title. It thinks even when told not to, and spent its 40 tokens on that. Thinking models now get 1,000.

| Check | Result |
|---|---|
| Title after the answer, three normal models | 1 to 2 s |
| Title from `deepseek-r1` | 10 to 16 s |
| `kill -9` while a title was being written | job found again after its lease, title written |
| Ollama unreachable | chat unchanged, job waits for its next attempt |

For the crash we moved the clock of the job forward instead of waiting five minutes.

---

## How to run and test

```bash
pnpm infra:up
pnpm api:dev             # adds the new table and the search index by itself
pnpm dev:hybrid          # second terminal: http://localhost:5173
```

Try this:

1. Ask something in a new chat and watch the sidebar. A moment after the answer, the title changes.
2. Type three letters of a word from an old answer into **Search chats**.
3. Open the **⋯** menu of a chat: rename, export, archive, delete.
4. Find archived chats in the account menu at the bottom left.
5. Delete a chat while it is answering, and ask something in a new one. It starts at once.

```bash
pnpm api:test            # 109 backend tests; no Ollama needed
pnpm check               # 174 web unit + contract tests
pnpm e2e                 # 140 browser runs on the mock, plus 4 skipped by design
pnpm e2e:real            # 30 browser runs on Spring Boot with a stand-in for Ollama
```

Look at the queue yourself: `SELECT type, status, attempts, last_error FROM jobs;`

### Where things live

```text
codefarm-ai-backend/src/main/java/in/codefarm/ai/
  jobs/JobQueue, JobHandler                        what other features use
  jobs/repository/JobRepository                    claim, retry, postpone, fail
  jobs/service/JobWorker                           runs one job after the other
  assistant/service/TitleJob                       the first job
  llm/InferenceScheduler                           runIfIdle: background work gives way
  conversation/repository/ConversationSearchQuery  search
  conversation/service/Snippets, MarkdownExport
codefarm-ai-frontend/src/features/
  conversations/LoadMore                           older chats, 30 at a time
  chat/useChatActions                              followTitle: looks for the new title
```

---

## Known limits

- **Titles are as good as the model.** Small models sometimes describe the answer instead of the topic. Rename wins.
- **Chats from before this milestone** keep their first words as a title.
- **Long answers hold up the title**, because it waits until the model is idle.
- **Failed jobs stay in the table** until someone deletes them. There is no screen for them.
- **Search doesn't forgive typing mistakes** and doesn't find the middle of a word.
- **Still to come:** editing, thumbs, switching versions, changing a chat's model, and removing temporary chats after 24 hours (4).

---

## Interview takeaways

### Concepts to know

- **Transactional enqueue:** the job is saved together with the data it belongs to.
- **`SKIP LOCKED`:** many workers, no waiting, no job taken twice.
- **Lease and fencing:** a time limit finds crashed workers, and a number keeps slow ones from doing damage.
- **At-least-once:** a job may run twice, so running it twice must be harmless.
- **Inverted index:** a list of words, each with the rows that contain it.

### Questions you might be asked

| Question | Short answer |
|---|---|
| Why not Redis or RabbitMQ? | One more service, and no shared transaction with our data. |
| Why not keep the row locked while the job runs? | It would hold a transaction and a connection open for as long as a model takes to write. |
| What if the worker dies? | The lease runs out, and the next claim takes the job again. |
| How do you keep background work from slowing users down? | It starts only when the model is idle, and is cancelled when a question arrives. |
| Why `simple` and not `english`? | Chats mix languages and class names. Prefixes cover most of what stemming would. |

### Talking points

- "The title uses the same GPU as the answers, so the hard part was getting out of the way."
- "All tests passed, and one real model still failed. Stand-ins show what you expect, not what is there."
- "We broke four rules on purpose. One wasn't caught, because a second check covered for it. Now both are tested."

---

## Conclusion

The app is now pleasant to use every day, and it has a place for work that can wait.

**Next: Milestone 4, Branching and model controls.** Edit a question, switch between versions, choose the model of a chat, and rate answers.
