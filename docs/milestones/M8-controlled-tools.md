# The Model Asks, the Server Decides: A Tool Loop With Approvals

*Milestone 8 of Codefarm AI: a local model can calculate, tell the time, search your files and, if you say yes, save a note.*

**Status:** done · 2026-12-20 · [Milestone tracker](../MILESTONES.md) · ADR [007](../adr/007-orchestrator-owned-tool-loop.md)

---

## Introduction

A model that "uses a tool" doesn't run anything. It writes a name and some arguments, and hopes someone acts on them. Who that someone is decides most of what can go wrong: a tool that doesn't exist, arguments that don't fit, a call that should have asked first, a loop that never ends, an answer that holds the GPU while it waits for a person.

In this milestone that someone is our own code, not the framework. Spring AI carries the tool definitions to Ollama and brings the calls back. Everything else (policy, checks, approvals, time limits, the audit trail and the loop) is ours, so it can be tested and changed.

---

## One turn, several rounds

```mermaid
flowchart TD
    Q[Question] --> M[Model, with tools offered]
    M -->|text only| A[Answer]
    M -->|asks for a tool| C{Offered?<br/>Arguments fit?}
    C -->|no| R[Refused and recorded<br/>the model is told why]
    C -->|yes, needs approval| W[Wait for the user<br/>model given to the next answer]
    C -->|yes| X[Run with a time limit]
    W -->|approved| X
    W -->|rejected or expired| D[The model is told]
    X --> T[Result, cut to the tool's limit]
    R --> M
    D --> M
    T --> M
    M -->|after 4 rounds| L[One more round without tools<br/>finish reason tool_limit]

    classDef input fill:#FEF3C7,stroke:#D97706,color:#78350F
    classDef run fill:#DBEAFE,stroke:#2563EB,color:#1E3A8A
    classDef wait fill:#EDE9FE,stroke:#7C3AED,color:#4C1D95
    classDef good fill:#DCFCE7,stroke:#16A34A,color:#14532D
    classDef bad fill:#FEE2E2,stroke:#DC2626,color:#7F1D1D
    class Q input
    class M,C,X,T run
    class W wait
    class A,L good
    class R,D bad
```

Each time the model asks, the runner hands the call to the `tools` module and gets back one of three answers: run it, ask the user, or refuse. A refusal is not an error. The model gets a tool message such as "There is no tool called "web_search". Use only the tools you were given." and may try again, or answer without it.

The loop has two limits. At most three calls run in one round, because a small model sometimes asks for the same thing four times at once. After four rounds the model is asked once more with no tools offered, so it has to answer with what it has, and the answer ends with `tool_limit`.

---

## The five tools

| Tool | What it does | Asks first |
|---|---|---|
| `calculator` | Exact decimals, `+ - * / % ^`, parentheses, `sqrt()`. Its own small parser, so nothing a model writes runs as code. | no |
| `current_time` | Now, in the user's zone or another IANA zone | no |
| `model_info` | Which model is answering, its window and capabilities | no |
| `document_search` | Searches the files this chat may use, with the model's own words | no |
| `save_note` | Adds `notes/<title>.md` to the user's library | **yes** |

`save_note` is the harmless tool the plan asked for: it changes something visible (a file appears on the Documents page), so it shows approvals for real, and nothing bad happens if a test approves it.

`document_search` follows the rules of Milestone 7. It searches the same scope, and its passages are numbered after those already in the prompt. So `[2]` in the answer can point to a passage found by the tool, and a marker that matches nothing is still removed.

---

## Waiting for a person without holding the GPU

```mermaid
sequenceDiagram
    participant R as Runner
    participant L as Model line
    participant T as Tools
    participant U as User
    R->>L: has the model
    R->>T: save_note(title, content)
    T-->>R: ask the user (expires in 5 min)
    R->>U: tool_approval_required
    R->>L: gives the model away
    Note over L: the next answer in line runs
    U->>T: approve, with a new title
    T-->>R: approved, with the user's values
    R->>T: run
    R->>L: joins again, never refused
    R->>R: next round
```

Three details matter:

- **The server decides when an approval expires.** The browser shows a countdown, but the runner waits only until `expiresAt`, and then marks it expired.
- **Decisions are atomic.** Approve and reject are one `UPDATE … WHERE status = 'AWAITING_APPROVAL' AND expires_at > now()`. A second click, a late click, or another user gets `409` or `404`, never a second run.
- **Edited arguments are checked again**: the same keys, nothing empty, and still fitting the schema. The `tool_call_started` event carries what really ran.

Joining the line again uses `rejoin()`, which can't be refused. The answer was accepted already, and the user just said yes, so `MODEL_BUSY` at that point would be the worst moment to fail.

---

## Every call is recorded

`tool_executions` keeps every call: refused ones with `UNKNOWN_TOOL` or `INVALID_ARGUMENTS`, approvals with when they were decided and what the user changed, and runs with their duration and a short summary. The result itself is not stored there. It is in the answer's tool part for the user, and the model's copy may contain text from the user's files.

After a restart, nothing is waiting or running any more. Pending approvals become `expired` and running calls `failed`, before the web server accepts requests.

---

## What the real models did

`pnpm eval:tools` runs eight questions on two models, each question in a new chat, with one small file in the library. The approval is always rejected, to see whether the model accepts a "no" ([report](../../evals/reports/tools-2026-12-19.md)).

| Model | Right tool, or none | Expected answer | Refused calls | Accepts a "no" | Median |
|---|---:|---:|---:|---:|---:|
| `qwen2.5:7b` | 8 of 8 | 6 of 6 | 0 | 1 of 1 | 4 s |
| `llama3.1:8b` | 8 of 8 | 5 of 6 | 0 | 1 of 1 | 6 s |

Both used the calculator instead of guessing, asked `current_time` with `Asia/Tokyo`, used no tool for "Thanks", and after the rejection said what they would have saved without asking again. Neither wrote an argument the schema refused.

What went wrong came from somewhere else:

- **One file in the library leaks into every answer.** Since Milestone 7, a chat that can use files always gets the best passages, even for "What time is it in Tokyo?". `qwen2.5:7b` added the on-call rota from the handbook to its time answer, and answered "Explain a Kafka consumer group" with only "The user's files don't cover it". `llama3.1:8b` spent 19 seconds explaining that the passage didn't answer "Thanks". This is the "search always finds something" problem of [explained/001](../explained/001-search-always-finds-something.md), now visible in answers.
- **`llama3.1:8b` ignored a tool result.** It called `model_info` and then said it has no physical presence instead of naming itself.

Both are recorded as known limits below. The first has a likely fix: when tools are offered, let the model decide with `document_search` instead of always adding passages. That changes the behaviour of Milestone 7, so it needs its own measurement.

---

## How to run and test

```bash
pnpm infra:up
pnpm api:dev                   # restart it: adds tool_executions by itself
pnpm dev:hybrid                # tool approvals now go to Spring Boot too
```

Try this:

1. Ask "What is 1234 times 5678?". A *Calculated* card appears above the answer.
2. Ask "Save a note titled Groceries with milk and eggs". Choose **Edit first**, change the title, and approve. The note appears on the Documents page.
3. Ask again and press **Reject**. The model says it didn't save anything.
4. Pick DeepSeek R1 and ask the same. It gets no tools, because it doesn't use them.

```bash
pnpm api:test            # 231 backend tests; no Ollama needed
pnpm check               # 182 web unit + contract tests
pnpm e2e                 # 144 browser runs on the mock, plus 4 skipped by design
pnpm e2e:real            # 64 browser runs on Spring Boot, with a stand-in model that calls tools
pnpm eval:tools          # real models, about 3 minutes for two
```

### Where things live

```text
codefarm-ai-backend/src/main/java/in/codefarm/ai/
  llm/ToolSpec, ToolCall, LLMEvent.ToolCallsRequested   the boundary
  llm/ollama/OllamaGateway                 definitions out, calls back, nothing run
  tools/Tools                              what the loop may ask
  tools/service/ToolService                policy, checks, approvals, time limits
  tools/service/*Tool                      the five tools
  tools/repository/ToolExecutionRepository the audit trail
  assistant/service/GenerationRunner       converse(): the loop
codefarm-ai-backend/src/main/resources/prompts/tools@v1.md
evals/tools.mjs, evals/scenarios/tools.json
```

---

## Known limits

- **Passages are added even when a tool would do.** See above. A question that has nothing to do with the user's files still gets their best passages.
- **Tool results aren't budgeted.** Each is cut to its tool's limit. Four rounds of the largest fit a 16K window, but not a much smaller one.
- **A restart loses a pending approval.** It expires, and the answer ends as interrupted.
- **No `GET /tools` yet.** No screen needs it: the assistant editor lists the built-in tools itself. It can come with custom assistants in Milestone 11.
- **`web_search` and `read_page` are in the contract but not offered.** A model that asks for them is refused. They arrive in Milestone 9.
- **One eval run per model**, with eight questions. It shows the size of the differences, not their exact rate.

---

## Interview takeaways

### Concepts to know

- **Tool calling (function calling):** the model returns a structured request instead of text.
- **Orchestrator:** the code that owns the loop between model and tools.
- **Human in the loop:** a person approves a step before it runs.
- **Schema validation:** checking arguments against JSON schema before anything runs.
- **Audit trail:** a record of every call, including refused ones.
- **Bounded loop:** limits on rounds and calls, so the model can't run forever.

### Questions you might be asked

| Question | Short answer |
|---|---|
| Why not let the framework run the tools? | Approvals, audit and limits must be testable and ours. The framework only carries definitions. |
| What do you do with a call to a tool that doesn't exist? | Refuse it, record it, and tell the model, so it can correct itself. |
| How do you avoid holding the GPU while a user decides? | Give up the place in the line, and join again after the decision. |
| How do you stop two approvals from both running a tool? | One conditional `UPDATE`, which only one decision can win. |
| How do you stop an endless tool loop? | Limit rounds and calls, then ask once more with no tools. |
| Is tool output trusted? | No. It is data, like retrieved passages, and the prompt says so. |

### Talking points

- "Spring AI 2 only passes tools on. We kept it that way: the model asks, our code decides."
- "An answer waiting for approval leaves the model's line, so another chat isn't stuck behind a person."
- "The eval found that tools worked and our own retrieval got in the way, which is a better finding than a green bar."

---

## Conclusion

The model can now do things, visibly. Each card in an answer is a call the server allowed, checked and recorded, and the one that changes something asked first.

**Next: Milestone 9, Web search and MCP.** Tools from the web and from other servers, which the model trusts even less.
