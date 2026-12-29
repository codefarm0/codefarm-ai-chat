# Codefarm AI: Architecture and Build Plan

| | |
|---|---|
| **Status** | Final, v1.0 (2026-11-11) |
| **Goal** | Build a feature-rich ChatGPT-style assistant to learn how such a product really works |
| **Stack** | React + TypeScript, Java + Spring Boot, PostgreSQL + pgvector, Ollama |
| **Runs on** | One developer machine. Infrastructure in Docker, Ollama native |
| **Approach** | UX mockups first, then the frontend against a mock API, then the backend, in small milestones that are each finished properly |
| **UX mockups** | https://claude.ai/artifact/CeE6FwacHZ7GDgxvXZsnCw (private until shared) |

---

## 1. Summary

Codefarm AI is a self-hosted AI assistant that runs entirely on a local machine. It owns the application layer: conversations, context, retrieval, memory, tools, orchestration and security. It uses open-source models through Ollama and does not train a foundation model.

The product is built for learning. Every milestone must therefore be small enough to understand fully, work end to end, and leave behind tests and written decisions. There are no calendar estimates.

### Decisions

| Area | Decision |
|---|---|
| Purpose | Local learning project. No public deployment planned |
| Build order | UX mockups, then frontend against a mock API, then backend (section 20) |
| API contract | Written first, as OpenAPI plus an SSE event schema. The frontend's mock and the backend both implement it |
| Codefarm.in | No integration for now (see section 24) |
| Infrastructure | Everything runs in Docker Compose, with ports bound to `127.0.0.1` |
| Model runtime | Ollama running natively, so it can use the Apple GPU |
| Applications in development | API and web run on the host, for fast restarts and IDE debugging |
| Inference | Local only. No hosted LLM APIs |
| Frontend | React + TypeScript + Vite |
| Backend | Java 25 (LTS), Spring Boot 4.1.x, Gradle, modular monolith |
| Execution model | Spring MVC with virtual threads. Reactor stays inside the Ollama adapter |
| Persistence | PostgreSQL with Flyway migrations and Spring Data JDBC (ADR 004) |
| Code structure | One package per feature, with the usual Spring layers inside it: controller, service, repository |
| Vector and keyword search | pgvector plus PostgreSQL full-text search (hybrid) |
| Background work | Postgres-backed job queue. No Redis |
| File storage | `ObjectStorage` interface over the S3 API, backed by SeaweedFS in Docker |
| Streaming | `POST` starts a generation, then a resumable `GET` SSE stream delivers it |
| AI integration | Spring AI 2.0.x `ChatModel`, wrapped by our own `LLMGateway` |
| Tool execution | Our orchestrator owns the tool loop. Spring AI never runs tools by itself |
| Authentication | Local accounts with Spring Security and an HttpOnly session cookie, from Milestone 1 |

---

## 2. Product scope

### Capabilities

1. **Chat:** streaming answers, Markdown, code highlighting, tables, stop, retry, and history that survives restarts.
2. **Conversation management:** create, list, search, rename, archive, delete, export, automatic titles and temporary chats.
3. **Branching:** edit a message or regenerate an answer without losing the earlier version, then switch between versions.
4. **Models:** model picker, per-message model identity, visible reasoning for models that support it.
5. **Personalisation:** custom instructions, reusable assistants, and memory the user can inspect and control.
6. **Context engine:** token budgets, conversation summaries, and predictable truncation rules.
7. **Documents:** upload, ingestion status, hybrid retrieval, answers with citations, and projects that group chats with files.
8. **Tools:** schema-validated, permission-checked tools with visible activity, approvals and an audit trail.
9. **Web search:** local metasearch with citations.
10. **Assistants:** built-in Tutor and Interview Coach, plus user-defined assistants.
11. **Later extensions:** artifacts panel, sandboxed code execution, image input, voice, deep research.

The product takes ChatGPT's feature set as a guide, with its own visual identity and its own learning-focused assistants.

### Non-goals

- Training a foundation model, or building an inference engine or vector database.
- Public hosting, billing, plans or multi-tenant operations.
- Microservices.
- Running model-generated shell commands or SQL outside a sandbox.

---

## 3. Architecture principles

1. **Modular monolith.** Business capabilities are separate modules that talk through explicit interfaces.
2. **Inference is a separate process.** The API calls Ollama over localhost and never embeds weights.
3. **Runtime independence.** Only the adapter knows about Ollama or Spring AI types.
4. **The backend owns state.** The browser is a view. Generations continue if the browser goes away.
5. **The model is not trusted.** Model output, documents and web pages are untrusted input.
6. **Ownership is enforced from the first table.** Every user-owned query is scoped by `user_id`, even with one real user.
7. **Vertical slices.** Each milestone delivers something that can be demonstrated and tested.
8. **Observable by design.** Every generation records its model, timing, status, usage and context composition.
9. **Understand before adding.** A library or container is added only when a milestone needs it and the reason is written down.

---

## 4. System architecture

```text
 HOST (macOS)                                     DOCKER COMPOSE
 +----------------------------------------+       +----------------------------+
 |  Browser                               |       |  postgres + pgvector       |
 |     |  same origin via Vite proxy      |       |  (from Milestone 0)        |
 |     v                                  |       |                            |
 |  React app (Vite, :5173)               |       |  seaweedfs S3 API          |
 |     |  REST + SSE                      |       |  (from Milestone 6)        |
 |     v                                  |       |                            |
 |  Spring Boot API (:8090)  -------------+-----> |  searxng                   |
 |     |                                  |       |  (from Milestone 9)        |
 |     |  native Ollama API               |       |                            |
 |     v                                  |       |  grafana otel-lgtm         |
 |  Ollama (:11434, Metal GPU)            |       |  (from Milestone 12)       |
 +----------------------------------------+       +----------------------------+
```

```text
 Spring Boot modular monolith

 identity    conversation    assistant (orchestrator)     projects
                                  |
        +-------------+-----------+----------+-------------+
        v             v           v          v             v
     context        memory       rag       tools          llm
   (budgets,                   (ingest,   (registry,   (gateway, catalog,
    summaries)                  hybrid)    approvals)   scheduler, adapter)
        |
        v
     platform: jobs, storage, usage, observability
```

Docker Desktop on macOS cannot give containers access to the Apple GPU, which is why Ollama stays native. If the API is ever containerised, it reaches Ollama through `host.docker.internal:11434`.

---

## 5. Environment and technology

### Development machine

| Item | Value |
|---|---|
| Machine | Apple M4 Pro, 12 cores, 24 GB unified memory, macOS 15.7 |
| Free disk | About 86 GB (2026-12-15) |
| Ports | Postgres 5433 and the API 8090, because 5432 and 8080 are used by other projects |
| Java | 25 installed. The shell default is 26, so the Gradle toolchain pins 25 |
| Gradle | 9.7.1 |
| Node | 22 |
| Docker | Compose v2.38 (Docker Desktop must be started before use) |
| Ollama | 0.40.16 (0.32.15 when the plan was written), native, listening on `127.0.0.1:11434` |

### Verified behaviour (measured or checked 2026-11-11)

These facts drive design decisions below. Re-check them when upgrading Ollama or Spring AI.

| Finding | How it was checked | Design consequence |
|---|---|---|
| Ollama's default context here is 4096 tokens | `/api/ps` | Always set `num_ctx` explicitly |
| A prompt that overflows `num_ctx` is cut with no error, to about half the window (4096 gave 2050 tokens, 32768 gave 16386). Still true in 0.40.16 | Sent an oversized prompt | The context builder must never exceed the budget. Compare `prompt_eval_count` with the estimate |
| The OpenAI-compatible `/v1` endpoint ignored `options.num_ctx` | Sent the same oversized prompt | The adapter uses the native Ollama API |
| A different `num_ctx` changes the loaded model instance | `/api/ps` between calls | One fixed `num_ctx` per model, in the catalog |
| `llama3.1:8b` memory: 4.9 GiB at 4K, 5.4 at 8K, 6.4 at 16K, 8.5 at 32K | `/api/ps` | Start at 16K context |
| `llama3.1:8b` generates about 23 tokens per second (19 with other programs running) | Measured at 8K and 16K | Background work must not block interactive chat |
| Closing the connection stops Ollama. Java's own `HttpClient` doesn't close it when a `WebClient` stream is cancelled, Reactor Netty does | Cancelled a stream against a test server, 2026-12-15 | The adapter sets Reactor Netty explicitly |
| `deepseek-r1` thinks even with `think: false`, and the thinking counts against `num_predict` | Asked for a title with a limit of 40: empty answer, 2026-12-15 | Thinking models get a higher limit for titles |
| Thinking arrives in `message.thinking`, separate from `message.content` | `deepseek-r1` stream | Reasoning needs its own stream event and storage part |
| Spring AI's Ollama `num-ctx` default is 2048 | Spring AI docs | Set it from the model catalog |
| `ChatModel.stream()` returns tool requests and does not execute them. `ChatClient` auto-executes through an advisor | Spring AI 2.x docs | Use `ChatModel` and own the loop |
| `internalToolExecutionEnabled` was removed in Spring AI 2.0 | Spring AI upgrade notes | Do not follow older tutorials that use it |
| Spring AI 2.0.x supports Spring Boot 4.0.x and 4.1.x | Spring AI docs | Boot 4.1.x with Spring AI 2.0.x |
| pgvector HNSW indexes `vector` up to 2,000 dimensions, and iterative scans are off by default | pgvector README | Both embedding models fit. Enable iterative scans for filtered search |
| MinIO's community repository is archived and read-only | Multiple reports, including the repository banner | Use SeaweedFS behind `ObjectStorage` |

### Installed models

| Model | Capabilities | Role for now |
|---|---|---|
| `qwen2.5:7b` | completion, tools | **Default chat model.** Best tool calling in the [Milestone 0 benchmark](../../evals/reports/chat-models-2026-12-15.md) (15 of 15) |
| `llama3.1:8b` | completion, tools | Alternative. Calls tools when none is needed |
| `deepseek-r1:latest` | completion, thinking | Reasoning and thinking UI. The catalog must not list `tools` for it: it failed every check that needed one |
| `mistral:latest` | completion, tools | Alternative |
| `qwen:latest` | completion only | Dated, likely to be removed |
| `qwen2.5-coder:1.5b-base` | completion, insert | Code autocomplete only, not chat |
| `nomic-embed-text:latest` | embeddings, 768 dimensions, 2048-token input | Default embedding model |
| `mxbai-embed-large:latest` | embeddings, 1024 dimensions, 512-token input | Comparison only |

Selection is benchmark-driven. Before adopting a newer model, check its license, tool-calling quality, and memory use at the chosen context size.

### Technology stack

| Layer | Choice |
|---|---|
| Frontend build | Vite, React, TypeScript |
| Styling and components | Tailwind CSS, shadcn/ui |
| Routing | React Router |
| Server state | TanStack Query |
| Transient UI state | Zustand |
| Forms | React Hook Form + Zod |
| Markdown and code | `react-markdown`, `remark-gfm`, Shiki |
| Backend | Spring Boot 4.1.x on Java 25, virtual threads enabled |
| Security | Spring Security, Spring Session JDBC |
| Persistence | Spring Data JDBC, plus `JdbcClient` for tree, search and queue queries. Flyway |
| AI integration | Spring AI 2.0.x (`spring-ai` Ollama `ChatModel` and embeddings) |
| Database | `pgvector/pgvector:0.8.7-pg18` |
| Object storage | SeaweedFS S3 API, used through the AWS SDK |
| Web search | SearXNG |
| Observability | Actuator, Micrometer, OpenTelemetry, `grafana/otel-lgtm` |
| Backend tests | JUnit, Spring Boot Test, Testcontainers |
| Frontend tests | Vitest, Testing Library, Playwright |

---

## 6. Backend design

Package by feature, with the standard Spring Boot layers inside each feature:

```text
in.codefarm.ai
├── CodefarmAiApplication
├── common/                  ErrorCode, ApiException, web/ (error handler, request ids)
├── conversation/            one feature = one module
│   ├── Conversations        interface other modules may call
│   ├── controller/          HTTP only: validate, call a service, return a DTO
│   ├── dto/                 request and response records, matching openapi.yaml
│   ├── service/             business rules, transactions, ownership checks
│   ├── repository/          Spring Data JDBC repositories and JdbcClient queries
│   └── entity/              records mapped to tables
└── ...
```

| Module | Holds |
|---|---|
| `identity` | Users, sessions, `CurrentUser` |
| `conversation` | Conversations, message tree, search, export |
| `assistant` | `AssistantOrchestrator`, `GenerationRunner`, event buffer |
| `context` | `ContextBuilder`, `TokenBudgetManager`, summaries |
| `llm` | `LLMGateway`, `ModelCatalog`, `InferenceScheduler`, `ollama/` |
| `documents` | Upload, ingestion, chunking, hybrid retrieval |
| `storage` | `ObjectStorage`, `s3/` |
| `projects` | Projects |
| `memory`, `tools`, `assistants` | Memories; registry, policy, approvals, `mcp/`; built-in and custom assistants |
| `health` | Status of the database and the model runtime |
| `platform` | Jobs, storage, usage, audit, observability |

Rules, checked by tests from Milestone 0 (`ArchitectureTest`):

- A module may use only the types in another module's **top package**. Everything in its sub-packages is private to it (Spring Modulith).
- No cycles between modules.
- Controllers never touch repositories or entities. Services and repositories know nothing about HTTP.

A layer is added when a feature needs it. A feature without tables has no `repository`.

### Key contracts

Domain code is imperative and uses plain Java records. Reactor types do not appear outside the Ollama adapter.

```java
public interface LLMGateway {
    // Blocks until the answer ends or is cancelled, and throws if it fails.
    void stream(LLMRequest request, Cancellation cancellation, Consumer<LLMEvent> onEvent);
}

// Finished carries the token counts. Milestone 8 adds ToolCallsRequested.
public sealed interface LLMEvent permits ContentDelta, ThinkingDelta, Finished {}

public interface ContextBuilder {
    // May write a summary first, so call it only while holding the model.
    Optional<AssembledContext> build(UUID userId, UUID conversationId, UUID questionId, Model model, Cancellation cancellation);
}

// A ticket is a place in the line. join() throws MODEL_BUSY when the line is full.
public class InferenceScheduler {
    Ticket join();
}

public interface AssistantTool {
    ToolDefinition definition();
    ToolResult execute(ToolArguments arguments, ToolExecutionContext context);
}

public interface ObjectStorage {
    void put(String key, InputStream content, long size, String contentType);
    InputStream get(String key);
    void delete(String key);
}
```

---

## 7. Data model

Migrations are the final schema. This section defines the shape. A column is added by the milestone that first uses it, and status values are stored in upper case. All IDs are UUIDs and all timestamps are `timestamptz`.

### Identity

```text
users          id, email (unique, lower case), password_hash, display_name, role,
               created_at, updated_at
               Sessions are in Spring Session's own two tables
user_settings  user_id (pk), custom_instructions, default_model_id,
               memory_enabled, updated_at
```

### Conversations and messages

Messages form a tree. `active_leaf_message_id` marks the branch being viewed, and the active thread is read with a recursive query from that leaf to the root. Siblings share a parent and are ordered by `created_at`.

```text
conversations  id, user_id, project_id?, assistant_id?, title, title_source,
               status, is_temporary, active_leaf_message_id?, default_model_id,
               created_at, updated_at, deleted_at?

messages       id, conversation_id, parent_message_id?, client_message_id?,
               role (user | assistant | tool), content (jsonb parts),
               content_text, search_vector, status, created_at, updated_at
               UNIQUE (conversation_id, client_message_id)

message_feedback     message_id (pk), user_id, rating, created_at
message_attachments  message_id, document_id
```

`content` is an ordered list of typed parts, so new features do not require a new message format:

```json
[
  { "type": "reasoning", "text": "..." },
  { "type": "text", "text": "Kafka rebalancing happens when..." },
  { "type": "tool_call", "executionId": "...", "name": "document_search", "arguments": {} },
  { "type": "citation", "marker": 1, "sourceType": "document", "sourceId": "...", "locator": "p. 4" }
]
```

`reasoning` parts are displayed but are not sent back to the model in later turns.

```sql
CREATE INDEX idx_conversations_user_updated
    ON conversations (user_id, updated_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX idx_messages_parent ON messages (parent_message_id);
CREATE INDEX idx_messages_search ON messages USING gin (search_vector);
```

### Generations

One row per attempt to produce an assistant message. It replaces a separate usage table, because usage is a query over generations.

```text
generations  id, user_id, conversation_id, assistant_message_id, model_id, status,
             finish_reason, error_code, error_detail,
             prompt_tokens, completion_tokens, estimated_prompt_tokens,
             prompt_version, context_manifest (jsonb), options (jsonb),
             assistant_id?, truncation (none | suspected)?,
             queued_at, started_at, first_token_at, completed_at
```

Status values: `queued`, `running`, `awaiting_approval`, `completed`, `failed`, `cancelled`, `interrupted`.

```sql
CREATE UNIQUE INDEX uq_active_generation_per_conversation
    ON generations (conversation_id)
    WHERE status IN ('queued', 'running', 'awaiting_approval');
```

### Models

```text
models  id, display_name, runtime, runtime_model, capabilities (jsonb),
        context_window, max_output_tokens, keep_alive, is_enabled,
        created_at, updated_at
```

`context_window` is the `num_ctx` sent on every request to that model.

### Summaries

```text
conversation_summaries  id, conversation_id, through_message_id, content,
                        model_id, prompt_version, created_at
token_ratios            model_id, ratio, updated_at
```

A summary is valid only when `through_message_id` lies on the active branch, so it stays correct after the user switches branches.

### Background jobs

```text
jobs  id, type, payload (jsonb), dedupe_key, status (queued | running | failed),
      attempts, max_attempts, run_after, locked_at?, last_error?, created_at
```

A finished job is deleted. `attempts` tells two runs of one job apart, so no `locked_by` is needed. A priority comes when a second job type needs one.

### Projects, documents and chunks

```text
projects   id, user_id, name, instructions, created_at, updated_at

documents  id, user_id, for_chat, project_id?, conversation_id?, in_temporary,
           file_name, mime_type, size_bytes, storage_key,
           status, stage, run_id, page_count, chunks_total, chunks_done,
           error_code, error_detail, created_at, updated_at
           scope: for_chat → chat, else project_id → project, else library (ADR 025)
           file_name unique per project or library, checked under a lock

document_chunks  id, user_id, document_id, chunk_index, content, search_vector,
                 page?, heading?

chunk_embeddings_768  chunk_id (PK), model, embedding vector(768)
```

Milestone 6 stores library files only. `scope`, `project_id` and `conversation_id` come with Milestone 7. `run_id` is new for every attempt, so work left over from an earlier one changes nothing.

`scope` decides which chats may use a file (ADR 018). A `chat` file has no `conversation_id` until the message it was attached to is accepted. Files never sent are deleted after 24 hours.

Originals are durable. Chunks and embeddings can always be rebuilt. An embedding model with a different dimension gets its own table through a migration, and the new index is built before switching over. `user_id` is copied onto chunks so retrieval can filter without a join.

### Memory

```text
memories  id, user_id, content, category, origin (explicit | extracted),
          source_message_id?, status (candidate | active | disabled),
          source_conversation_id?, confidence, embedding vector(768), embedding_model_id,
          expires_at?, created_at, updated_at
```

Deleting a memory deletes the row, including its embedding. Deleting a conversation clears `source_message_id` and `source_conversation_id`, and keeps the memory (ADR 019).

### Tools and audit

```text
tool_executions  id, user_id, generation_id, name, arguments, edited_arguments?,
                 status (awaiting_approval | running | succeeded | failed |
                 rejected | expired | cancelled), error_code?, error_detail?,
                 summary?, expires_at?, decided_at?, duration_ms?, created_at,
                 completed_at?
                 The result itself isn't kept: it is in the answer's tool part,
                 and the model's copy may hold the user's file text.

audit_events     id, user_id, action, resource_type, resource_id, outcome,
                 detail (jsonb), created_at
```

### Assistants

```text
assistants  id, user_id? (null = built-in), name, description, system_prompt,
            default_model_id?, tool_policy (jsonb), created_at, updated_at
```

**As built (Milestone 11, ADR 028):** built-ins have `user_id` null and a `prompt` naming a versioned file (`tutor@v1`); yours have `instructions`. The tool policy is `allowed_tools text[]` of built-in tool names. `conversations` and `generations` have `assistant_id`, set to null when the assistant is deleted. The assistant goes into the system message after the general prompt and is recorded in `promptVersion`. Tools outside its policy are not offered, and a call of one is refused with `NOT_ALLOWED`. `pnpm eval:assistants` checks the built-in prompts.

---

## 8. Assistant turn lifecycle

A generation runs independently of any HTTP connection.

```text
POST /conversations/{id}/messages
   |  authenticate, verify ownership, reject duplicate clientMessageId
   |  insert user message + empty assistant message + generation (queued)
   |  return 202 { userMessageId, assistantMessageId, generationId }
   v
GenerationRunner (virtual thread)            Browser
   |  acquire inference permit               |
   |  build context within budget            |  GET /generations/{id}/events
   |  start the model stream                 |  (SSE, Last-Event-ID to resume)
   |     |                                   |
   |     +--> append to event buffer --------+--> render deltas
   |     +--> flush content to DB about once a second
   |
   |  tool calls requested?
   |     yes: validate -> authorize -> approve if required -> execute
   |          -> append result -> call the model again (bounded)
   |     no:  continue
   v
Persist final content, usage and background jobs -> emit terminal event
```

### Rules

- **Resume:** each active generation keeps an in-memory buffer of numbered events. A reconnecting client sends the last id it received, as the `lastEventId` query parameter or the `Last-Event-ID` header, and receives what it missed. Without either, replay starts from event 1. After the buffer is gone, the client reads the finished message over REST.
- **Cancel:** `POST /generations/{id}/cancel` disposes the model stream, keeps the partial text, and marks the generation `cancelled`.
- **Restart safety:** on startup, any `queued`, `running` or `awaiting_approval` generation becomes `interrupted`, and the UI offers Retry.
- **One at a time:** the partial unique index allows one active generation per conversation.
- **Idempotent send:** a repeated `clientMessageId` returns the original generation.
- **Heartbeats:** the SSE stream sends a comment about every 15 seconds.
- **Bounded loop:** at most 5 tool rounds per generation, with per-tool and overall deadlines.

---

## 9. Inference layer

### Ollama adapter rules

- Use Spring AI `OllamaChatModel` through the native Ollama API. Do not use the `/v1` compatibility endpoint.
- Do not use `ChatClient` for generation, because it auto-executes tools.
- Always send `num_ctx` and `keep_alive` from the model catalog.
- Map chunk metadata `thinking` to `ThinkingDelta`.
- Aggregate streamed chunks, then check for tool calls.
- Use `MODEL_UNAVAILABLE` only when Ollama can't be reached, because the web app then says "start Ollama".
- Convert all Spring AI and Ollama types at the adapter boundary.

If Spring AI blocks a needed behaviour, a small client for `/api/chat` can replace it behind `LLMGateway`. That is the purpose of the boundary.

### Inference scheduler

The machine can usefully run one chat generation at a time.

| Priority | Work | Behaviour |
|---|---|---|
| Interactive | User-visible generations | Runs first. Bounded queue of 4, then rejected with `MODEL_BUSY` |
| Background | Titles, summaries, memory extraction | Runs only when no interactive work is there, and is cancelled when some arrives |
| Embedding | Ingestion and query embeddings | Uses a separate small permit, because the model is small and fast |

### Model catalog and routing

The catalog starts with one verified model and is seeded by migration. The API lists every enabled model and marks those that Ollama doesn't have (`available: false`). Users choose models explicitly. Automatic routing is out of scope until benchmarks justify it.

Tool support comes from the catalog's capabilities. Models without `tools` never receive tool definitions.

---

## 10. Context engineering

### Layers, in priority order

1. System instructions and safety rules.
2. Current user request and attachments.
3. Custom instructions and assistant prompt.
4. Recent messages on the active branch.
5. Retrieved documents and web results.
6. Relevant memories.
7. Conversation summary.

### Default budget for a 16K context window

| Component | Tokens |
|---|---:|
| System instructions | 1,000 |
| Custom instructions and memory | 1,000 |
| Conversation summary | 1,500 |
| Recent conversation | 5,000 |
| Retrieved passages | 4,000 |
| Current request and tool definitions | 1,000 |
| Output and safety margin | 2,500 |
| **Total** | **16,000** |

Budgets scale with each model's `context_window` and are configuration, not code. Milestone 5 sets only the limits it needs: the safety margin, the summary, and how many recent messages a summary leaves alone (ADR 024).

### Behaviours

- Unused allowance flows to recent conversation first.
- Assembly is deterministic for a given state, so it can be unit tested.
- Older turns are dropped only when a summary covers them.
- An oversized current request is rejected with a clear error rather than truncated.
- Retrieved content is placed in delimited data blocks and is never merged with system instructions.
- `context_manifest` records what was included, with token counts but no content.

### Token counting

Java has no tokenizer that matches every local model. Use a per-model estimate (characters per token), then calibrate it from `prompt_eval_count`. Keep a safety margin. Log a warning when the actual count is half of `num_ctx`, or more than a prompt may have, since those are the truncation signatures.

---

## 11. Background jobs

A small queue in Postgres, claimed with `FOR UPDATE SKIP LOCKED`. It is written by hand because it is small and teaches the pattern.

| Job | Introduced in |
|---|---|
| `generate_title` | Milestone 3 |
| `summarize_conversation` | Milestone 5 |
| `ingest_document` | Milestone 6 |
| `extract_memory_candidates` | Milestone 10 |

Requirements: retries with backoff, a maximum attempt count, a dedupe key, recovery of locks left by a crash, and a guarantee that job failures never break chat.

---

## 12. Documents and retrieval

### Ingestion

```text
Upload -> validate type, size, name -> store original -> status: processing
   -> ingest_document job -> extract text and structure -> chunk
   -> embed -> index -> status: ready (or failed, with a reason and Retry)
```

- Start with text, Markdown and PDF. Add DOCX and source-code parsing later.
- Chunk by structure first, at about 500 tokens with about 60 overlap, and tune using evals. `nomic-embed-text` accepts at most 2048 tokens.
- Preserve page and heading so that citations are useful.
- Deleting a document removes its file, chunks and embeddings.

### Hybrid retrieval

Technical questions often contain exact class names and error messages, which vector search alone handles poorly.

```text
Question -> ownership and project filter
   +--> vector search (top 30, iterative scan on)
   +--> full-text search (top 30)
   -> reciprocal rank fusion -> deduplicate -> fit to budget
   -> context builder -> answer with numbered citations
```

- Every retrieval query filters by `user_id` first.
- Use `SET LOCAL hnsw.iterative_scan = 'relaxed_order'` so filtering does not return too few results.
- Word search uses the `english` configuration, and rare words count more (ADR 005). Compare it with `simple` in the evaluation of Milestone 7, since stemming can damage identifiers.
- Add a reranker only if evals show a benefit.
- Validate citations after generation, and drop any marker that does not match a supplied source.

### In answers (Milestone 7, ADR 025)

- A chat uses its own attachments, its project's files and the library. Another project's files and other chats' attachments are never searched.
- No search when the chat can use no ready files. Passages of the files sent with the question come first; all passages together take at most a quarter of the window.
- Passages go into the user's message inside `<documents>` tags, never into the system message. Closing tags inside a file are broken up.
- A `citation` event is sent the first time a valid marker appears. When the answer ends, markers that match no passage are removed from the saved text, outside code.
- A folder import sends each Markdown or MDX file with its path in the folder, which becomes its name. MDX imports, exports and component tags are left out; front matter gives only its title.

---

## 13. Tools and agent controls

Each tool defines a stable name, description, JSON input schema, required permission, approval requirement, timeout, and result size limit.

```text
Model requests a tool
   -> tool exists and is allowed for this user and assistant?
   -> arguments valid against the schema?
   -> approval needed? status awaiting_approval, inference permit released
   -> execute with timeout -> audit -> truncate the result -> back to the model
```

The model can only ask. The backend decides.

### As built (Milestone 8, ADR 007)

- Spring AI only carries tool definitions to Ollama and returns the model's calls. `GenerationRunner` owns the loop: at most 4 rounds with tools and 3 calls a round, then one round without tools that has to answer (`tool_limit`).
- Tools are offered only to models with the `tools` capability. Their instructions and definitions are counted with the user's message in the estimate.
- A call to a tool that isn't offered, or with arguments that don't fit its JSON schema, is refused, recorded in `tool_executions`, and explained to the model.
- `save_note` needs approval: it adds a Markdown note to the user's library. While it waits, the answer leaves the model's line, and joins it again afterwards. Approvals expire after 5 minutes, decided by the server.
- Cancel interrupts a running tool and stops a wait for approval. A restart expires every pending approval.
- Passages found by `document_search` are numbered after those in the prompt and can be cited.

### As built (Milestone 9, ADR 026)

- `web_search` asks SearXNG, which runs in Compose. `read_page` reads public pages only: the address check is in its HTTP client's resolver, so the checked address is the one connected to. Redirects are checked again.
- Web results are cited as `web` sources, by their address.
- MCP servers come only from `mcp-servers.yaml`. Their tools are named `server__tool` and take the same path as built-in tools. They ask first unless listed as read-only there. `GET /tools` and Settings show what is offered.
- An approval asked for after the answer read a web page or a tool's output says so.

### Tool rollout

| Stage | Tools |
|---|---|
| Milestone 8 | Calculator, current time, model info, document search |
| Milestone 9 | Web search, page reader, MCP-provided tools |
| Later | Side-effecting tools, always with approval |

MCP servers are allowlisted in configuration. Their tools go through the same policy, approval and audit path as built-in tools, and their output is treated as untrusted.

---

## 14. Memory

History is what was said. Memory is what is chosen for reuse.

The rollout is deliberately cautious, because automatic extraction depends on the judgement of a small local model.

1. **Explicit first:** "remember that..." creates an active memory, and the user sees it happen.
2. **Candidates next:** a background job proposes memories with status `candidate`, and the user approves them.
3. **Automatic activation** is considered only after evals show it is reliable.

Rules: retrieve by relevance rather than injecting everything. Never store secrets or sensitive personal data by default. Keep provenance. Provide a global off switch. Temporary chats never create memories.

### As built (Milestone 10, ADR 027)

- "Remember that…" is recognised by the server, saved at once and shown as a `save_memory` card, without the model.
- Active memories are used when their `nomic-embed-text` similarity to the request is at least 0.55: at most 5, within 3% of the window, in the system message after the custom instructions. Without the embedding model, memories that share a word with the request are used.
- `extract_memory_candidates` reads only the user's message, and only when it is about the writer. The server drops suggestions that share no word with the message, secrets, sensitive topics and repeats.
- `pnpm eval:memory` measures the threshold and the models' suggestions.
- The table has no category, confidence or expiry columns yet.

---

## 15. API

The browser talks only to the Spring Boot API. All endpoints are under `/api/v1`.

| Method | Path | Purpose | Milestone |
|---|---|---|---|
| POST | `/auth/register` | Create account | 1 |
| POST | `/auth/login` | Start session | 1 |
| POST | `/auth/logout` | End session | 1 |
| GET | `/auth/me` | Current user | 1 |
| POST | `/conversations` | Create conversation | 1 |
| GET | `/conversations` | List, paginated, filtered by status or project | 1 |
| GET | `/conversations/{id}` | Conversation details | 1 |
| PATCH | `/conversations/{id}` | Rename, archive, move | 3 |
| DELETE | `/conversations/{id}` | Delete | 3 |
| GET | `/conversations/search?q=` | Full-text search | 3 |
| GET | `/conversations/{id}/export` | Markdown or JSON export | 3 |
| GET | `/conversations/{id}/messages` | Active thread, with sibling information | 1 |
| PUT | `/conversations/{id}/active-leaf` | Switch branch | 4 |
| POST | `/conversations/{id}/messages` | Send a message and start a generation (202) | 1 |
| POST | `/messages/{id}/regenerate` | New assistant sibling (202), used by Retry | 2 |
| POST | `/messages/{id}/edit` | New user sibling and generation (202) | 4 |
| PUT | `/messages/{id}/feedback` | Thumbs up or down | 4 |
| GET | `/generations/{id}` | Status and metadata | 1 |
| GET | `/generations/{id}/events` | SSE stream, resumable | 1 |
| POST | `/generations/{id}/cancel` | Stop generating | 2 |
| GET | `/models` | Available models | 1, from Ollama in 2 |
| PATCH | `/auth/me` | Change the display name | 4 |
| GET, PATCH | `/settings` | Custom instructions, default model, memory switch | 4 |
| GET | `/health` | Database and Ollama status | 0 |
| GET | `/usage` | Answers and tokens per model | 12 |
| GET | `/account/export` | Everything stored for the user, as JSON | 12 |
| DELETE | `/account` | Delete the account and its data | 12 |
| CRUD | `/projects` | Projects | 7 |
| POST, GET | `/documents` | Upload and list | 6 |
| GET, DELETE | `/documents/{id}` | Status, delete | 6 |
| POST | `/documents/{id}/reprocess` | Retry or reindex | 6 |
| GET | `/documents/search` | Passages for a question, with the reason each was found | 6 |
| GET | `/tools` | Tools available to this user | 8 |
| POST | `/tool-executions/{id}/approve` | Approve a tool call | 8 |
| POST | `/tool-executions/{id}/reject` | Reject a tool call | 8 |
| CRUD | `/memories` | Inspect, add, correct, disable, delete | 10 |
| CRUD | `/assistants` | Built-in and custom assistants | 11 |

`openapi.yaml` is the source of truth. This table only says which milestone implements what.

Errors use RFC 9457 problem details with a stable `code`, such as `MODEL_BUSY` (503, the queue is full and nothing was saved) or `CONTEXT_TOO_LARGE` (413).

### Streaming contract

Because login uses a same-origin cookie, the browser's native `EventSource` works. In development, Vite proxies `/api` to Spring Boot.

The client manages reconnection itself rather than using `EventSource`'s built-in retry. On an error it closes the source and reopens it with `?lastEventId=<last id>`, with backoff. Two reasons, both found in Milestone F0:
- Chromium does not pass `Last-Event-ID` to a service worker on a native reconnect (verified 2026-11-11 with a pass-through worker). Behind MSW, or any future service worker, native resume silently restarts from event 1.
- A new `EventSource` cannot set headers, so resuming after a page refresh needs the query parameter anyway.

The server accepts both forms, and the header wins. The client reducer also drops any event id it has already applied, so a replay can never duplicate text.

```text
id: 42
event: content_delta
data: {"v":1,"text":"Kafka "}
```

| Event | Meaning |
|---|---|
| `generation_queued` | Waiting for the model, with queue position. Sent again when the position changes |
| `generation_started` | Model selected and context built |
| `thinking_delta` | Reasoning text |
| `content_delta` | Answer text |
| `tool_call_requested` | The model asked for a tool |
| `tool_approval_required` | The user must decide |
| `tool_call_started`, `tool_call_completed` | Execution progress |
| `citation` | A validated source reference |
| `usage` | Token counts and timing |
| `generation_completed`, `generation_failed`, `generation_cancelled` | Terminal events. The client closes the stream |

Deltas are batched on the server, about every 30 to 50 ms, to reduce rendering and network churn.

---

## 16. Frontend

### Design reference

The UX mockups are at https://claude.ai/artifact/CeE6FwacHZ7GDgxvXZsnCw. They cover chat with streaming, new chat, the Under the hood panel, tools and approvals, projects and documents, memory settings, mobile, sign-in, and system states.

| Token | Value |
|---|---|
| Ground and surface | `#F7F8F6`, `#FFFFFF`, sidebar `#EEF2EF` |
| Text and muted text | `#18201C`, `#56635C` |
| Accent and soft accent | `#1E6B52`, `#E2F0E8` (text on soft: `#134634`) |
| Borders | `#DCE3DE`, `#E6EBE7` |
| Warning and error | amber `#FDF6EC` / `#8A4305`, red `#FDF5F4` / `#8F1D14` |
| Code blocks | `#13201B` background, `#E3ECE7` text |
| Type | Space Grotesk for headings, Inter for body, JetBrains Mono for code |
| Shape | 10 px controls, 14 to 20 px cards and composer, touch targets at least 44 px |

These become Tailwind theme tokens in Milestone F0, with a dark theme derived from them. The mockups are the source of truth for layout. Where the mockups and this document disagree on behaviour, this document wins and the mockups are updated.

Two features come from the learning focus:
- **Under the hood panel:** for any answer, shows the context breakdown, truncation check, timing, sources and request details. It reads `context_manifest` and generation metadata.
- **Runtime status:** the sidebar shows whether Ollama is reachable, from the health endpoint.

### Component tree

```text
App
├── Auth (login, register)
├── MainLayout
│   ├── Sidebar: new chat, search, projects, conversation list, user menu
│   └── ChatLayout
│       ├── Header: model picker, assistant, conversation actions
│       ├── MessageList
│       │   ├── UserMessage (edit, version switcher)
│       │   ├── AssistantMessage (copy, regenerate, feedback, versions)
│       │   ├── ReasoningPanel, CodeBlock, Citations
│       │   └── ToolActivityCard (status, approve, reject)
│       └── Composer: text, attachments, send and stop
└── Settings: profile, instructions, models, memory, usage
```

### Streaming performance

- Apply tokens once per animation frame.
- Split Markdown into blocks and memoize finished blocks. Only the last block re-renders while streaming.
- Highlight code when a block is complete, and lazy-load Shiki languages.

### State

Server data lives in TanStack Query. A single streaming store in Zustand holds active generations and their last event ID. When a generation ends, the store invalidates the matching query and clears its entry. Opening a conversation with an active generation reconnects automatically.

### UX requirements

Responsive layout, loading, empty and error states, auto-scroll that stops when the user scrolls up, keyboard shortcuts (Enter, Shift+Enter, stop, new chat), focus management, and screen-reader announcements for streamed answers.

---

## 17. Security and privacy

A local project is still a good place to practise doing this correctly, and some risks apply even on one machine.

### Local boundaries

- All Compose ports bind to `127.0.0.1`.
- Ollama stays on loopback. The browser never calls it.
- Credentials live in an uncommitted `.env`, with a committed `.env.example`.

### Identity and isolation

- Hash passwords with Argon2 or BCrypt. Use HttpOnly, SameSite session cookies and CSRF protection.
- Verify ownership on every read and write, in the backend.
- Automated tests prove that a second user cannot access the first user's data.

### Model and content safety

- Treat user input, documents, web pages, tool results and model output as untrusted.
- Render Markdown without raw HTML.
- **Do not load remote images from model output.** A prompt-injected image URL can leak conversation data. Show them as links, and back this up with a Content Security Policy.
- Open links with `rel="noopener noreferrer"`.
- Injection defence relies on tool policy and least privilege, not on prompt wording.
- Validate uploads by content as well as extension, and limit their size.
- Web tools block private and loopback addresses to prevent SSRF.

### Logging

Do not log prompts, document text or memory content by default. Use IDs and counts.

---

## 18. Observability

| Stage | What is added |
|---|---|
| Milestone 0 | Actuator health including database and Ollama, structured logs with request IDs |
| Milestone 2 | Generation timing, time to first token, tokens per second, queue wait |
| Milestone 3 | Job metrics and failures |
| Milestone 12 | Traces and dashboards through `grafana/otel-lgtm` |

---

## 19. Testing and evaluation

### Software tests

- Unit tests for domain logic, tree walking and context budgeting.
- Integration tests with Testcontainers on the real `pgvector` image.
- A `FakeLLMGateway` that scripts streams, errors, delays and tool calls, so tests are fast and need no model.
- Authorization tests for each new resource.
- Playwright journeys with the fake gateway, plus a small manual-run suite against real Ollama.
- Streaming tests for disconnect and resume, cancel, restart recovery and double send.

### AI evaluation

Keep scenarios in `evals/` and run them through a CLI that writes a timestamped report. Prompts are versioned files, and the version is stored on each generation. Run the relevant set whenever a model, prompt or retrieval setting changes.

| Introduced in | Measures |
|---|---|
| Milestone 0 | Model benchmark: quality, speed, memory, tool-calling |
| Milestone 5 | Context retention and summary fidelity |
| Milestone 7 | Retrieval hit rate, citation accuracy, unsupported claims |
| Milestone 8 | Tool selection and argument correctness, prompt injection resistance |
| Milestone 10 | Memory precision and relevance |
| Milestone 11 | Assistant behaviour, such as whether Tutor really withholds the answer |

Thumbs feedback from Milestone 4 supplies real examples for these sets.

---

## 20. Delivery plan

Work one milestone at a time. Each has a clear outcome and is demonstrated before the next one starts.

**A milestone is complete only when:**

1. Its outcome works end to end, without manual database edits.
2. Automated tests pass, including failure and recovery paths.
3. Ownership checks exist for anything new.
4. Docs and ADRs are updated.

### Build order

| Phase | Work | Result |
|---|---|---|
| A. Design | UX mockups, reviewed and revised | Agreed screens and states |
| B. Frontend | Milestones F0 to F4, against a mock API | The whole UI working in the browser, with scripted answers |
| C. Backend | Milestones 0 to 12, replacing the mock one feature at a time | The real product |

**The contract is the safeguard.** Building the UI first only works if the backend later matches what the UI expects. So F0 writes the API contract (`docs/api/openapi.yaml` plus the SSE event schema in section 15) before any screen. The mock is built from that contract, and in Phase C the backend is tested against the same contract. A change to either side starts with a change to the contract.

The mock is Mock Service Worker (MSW) running in the browser. Its generation simulator must reproduce the hard cases, not just the happy path: queueing, slow first token, reasoning, tool calls and approvals, citations, a dropped connection with replay from the last event id, cancellation, interruption and errors. A development toolbar switches between these scenarios.

In Phase C, each milestone's UI work already exists. Its frontend scope becomes: switch the feature from the mock to the real API, run the end-to-end tests against the real backend, and fix any drift.

---

### Milestone F0: Web foundation and API contract

**Outcome:** a running web app with the design tokens, a typed API client and a mock backend.

**Scope**
- Initialise git and the monorepo (section 21).
- Vite, React, TypeScript, Tailwind with the mockup tokens and a dark theme, shadcn/ui, React Router, TanStack Query, Zustand.
- `openapi.yaml` and the SSE event schema, with TypeScript types generated from them.
- MSW handlers with an in-memory store, and the generation simulator with its scenario toolbar.
- Vitest, Testing Library and Playwright set up.

**Acceptance**
- `pnpm dev` starts the app with mock data, and the mock can be switched off with one setting.
- Types come from the contract, not hand-written copies.
- A sample stream from the simulator passes schema validation.

**Learning focus:** contract-first design, MSW, design tokens.

---

### Milestone F1: Chat core

**Outcome:** the main chat screen works, with streaming answers from the simulator.

**Scope**
- App layout, sidebar, conversation list, chat view and composer, matching the mockups.
- Streaming store with `EventSource`, resume from the last event id (client-managed reconnect), Stop.
- Safe Markdown and code rendering, with block memoization and frame batching.
- Every state on the System states mockup.

**Acceptance**
- A long streamed answer stays smooth.
- Refreshing mid-answer resumes with no lost or repeated text, in the simulator.
- Remote images in answers are not fetched.
- Playwright covers send, stream, stop, retry and reconnect.

**Learning focus:** SSE on the client, rendering performance.

---

### Milestone F2: Chat experience

**Outcome:** everything a user does with conversations works in the UI.

**Scope**
- Search, rename, archive, delete, export.
- Edit and regenerate with version switchers.
- Model picker, reasoning panel, feedback, temporary chat.
- Sign-in and registration screens against mock auth.
- Mobile layout and keyboard shortcuts.

**Acceptance**
- Branch switching shows the correct thread.
- Main flows pass Playwright at desktop and phone sizes.
- Keyboard-only use works for send, stop, new chat and navigation.

**Learning focus:** tree-shaped state in the UI, accessibility.

---

### Milestone F3: Knowledge and tools UI

**Outcome:** projects, documents, citations and tools are usable against the mock.

**Scope**
- Projects page, file upload with live processing status, retry.
- Citation chips with source preview.
- Tool activity cards, approval flow, web search results.
- Under the hood panel.

**Acceptance**
- Each document status in the mockup can be reached in the simulator.
- Approve, reject and expiry all resolve the generation correctly.
- The Under the hood panel matches the generation metadata in the contract.

**Learning focus:** asynchronous status UX, human-in-the-loop design.

---

### Milestone F4: Personalisation UI

**Outcome:** settings, memory and assistants are complete in the UI.

**Scope**
- Settings sections, custom instructions.
- Memory list, suggestions, pause, edit, delete, global switch.
- Assistant picker on the new-chat screen, and custom assistant editing.

**Acceptance**
- All memory actions work against the mock, and the global switch is respected by the simulator.
- The phase ends with a full walkthrough of every mockup screen in the running app.

**Learning focus:** forms with React Hook Form and Zod.

---

### Milestone 0: Foundation

**Outcome:** a clean repository where every service starts from documented commands, and a chosen starting model.

**Scope**
- Add Docker Compose with Postgres and pgvector.
- Create the Spring Boot app with the Java 25 toolchain, Flyway, virtual threads and module-boundary tests.
- Add contract tests that check the API against `openapi.yaml`.
- Point the web app's `/api` proxy at Spring Boot, with a switch to move one feature at a time off the mock (ADR 020).
- Add health endpoints for the database and Ollama.
- Run a first model benchmark and record the result.
- Write the first ADRs.

**Acceptance**
- `docker compose up -d` starts Postgres, and its data survives `docker compose down` and `up`.
- Migrations run, and the `vector` extension is present.
- Health reports database and Ollama status.
- A test container or Compose service confirms that `host.docker.internal:11434` reaches Ollama.
- The README takes a fresh checkout to a running app.

**Learning focus:** Gradle toolchains, Flyway, Compose, module boundaries.

---

### Milestone 1: Accounts and conversations

**Outcome:** a user logs in, creates a conversation, sends messages, and sees a stubbed reply stream in and persist.

**Scope**
- Register, login, logout, sessions and CSRF.
- `CurrentUser` and ownership checks.
- Conversation and message-tree schema.
- `POST` message with `clientMessageId`, and a `FakeLLMGateway` reply.
- Streaming for the stubbed reply: generation rows, the numbered event buffer, and the SSE endpoint with `lastEventId` replay. The finished web app follows every answer over SSE, so it can't work without this.
- Startup recovery: an answer cut off by a restart becomes `interrupted`. Without it, its chat would stay busy forever.
- `GET /models` from a seeded catalog.
- Switch the web app's `auth` and `chat` features to the real API (`VITE_API_REAL`).

**Acceptance**
- History survives refresh and application restart.
- A second user cannot read or write the first user's data.
- A double submit creates one message.
- The active thread is loaded through the tree.
- The stubbed reply streams word by word, and a refresh mid-reply resumes it.

**Learning focus:** Spring Security, tree queries, integration tests.

---

### Milestone 2: Streaming assistant

**Outcome:** real answers from a local model stream into the UI, can be stopped, and survive a page refresh.

**Scope**
- `LLMGateway`, Ollama adapter, model catalog checked against what Ollama has installed.
- Generation lifecycle on top of Milestone 1's buffer and SSE: cancel, and Retry through `regenerate`.
- Deltas batched every 30 to 50 ms.
- Inference scheduler with one interactive permit.
- Streaming store, Markdown and code rendering with the safety rules.
- Error handling for an unavailable model or missing model.

**Acceptance**
- Tokens appear progressively, and time to first token is recorded.
- Refreshing mid-answer resumes the stream with no lost or repeated text.
- Stop halts generation at Ollama and keeps the partial text.
- Restarting the API marks in-flight work `interrupted`, with Retry available.
- A request sends the configured `num_ctx`, confirmed through `/api/ps`.
- Stopping Ollama gives a clear error and leaves the conversation intact.
- A remote image in model output is not fetched.

**Learning focus:** SSE, virtual threads, cancellation, streaming rendering.

---

### Milestone 3: Everyday chat experience

**Outcome:** the app is comfortable for daily use.

**Scope**
- Sidebar, new chat, rename, archive, delete, pagination.
- Full-text conversation search.
- Job queue, with automatic titles as its first job.
- Copy, retry, export to Markdown and JSON.
- Responsive layout, keyboard shortcuts, loading, empty and error states.

**Acceptance**
- Conversations are fully manageable from the UI.
- A title appears without slowing the answer.
- A failed title job retries and never affects chat.
- A job left locked by a crash is recovered.
- Search finds text inside messages, within the user's own data only.

**Learning focus:** `SKIP LOCKED` queues, Postgres full-text search.

---

### Milestone 4: Branching and model controls

**Outcome:** users can explore alternatives without losing anything, and control how the assistant behaves.

**Scope**
- Edit and regenerate as new siblings, with a version switcher.
- Model picker, and model identity on every answer.
- Reasoning panel for thinking models.
- Custom instructions and default model.
- Temporary chats and thumbs feedback.

**Acceptance**
- Earlier versions always remain reachable.
- Switching branch persists after refresh.
- Model selection appears in generation metadata.
- Reasoning is shown separately and is not sent back to the model.
- Temporary chats are removed according to their defined rule.

**Learning focus:** conversation trees in practice, model capability differences.

---

### Milestone 5: Context engine

**Outcome:** long conversations keep working, within the model's real limits.

**Scope**
- `ContextBuilder` with policies and per-model budgets.
- Token estimation calibrated from actual counts.
- Summaries, branch-aware, generated in the background.
- Context manifest, plus a debug view in the UI.
- First eval set.

**Acceptance**
- Assembly is deterministic and unit tested.
- Requests never exceed the budget, and the truncation signature never appears in the long-conversation test.
- A fact from early in a long conversation can still be recalled through the summary.
- An oversized request gets `CONTEXT_TOO_LARGE`.
- Switching branch uses only summaries valid for that branch.

**Learning focus:** context engineering, tokens, evaluation basics.

---

### Milestone 6: Documents pipeline

**Outcome:** files can be uploaded and become searchable.

**Scope**
- SeaweedFS in Compose, `ObjectStorage`.
- Upload validation and the document list with live status.
- Text, Markdown and PDF extraction, chunking, embeddings.
- Hybrid retrieval as a service, with a debug search screen.

**Acceptance**
- Uploading shows progress through to ready or failed.
- A failed file can be retried.
- A search returns the expected passages for a known question.
- Another user's chunks can never be returned.
- Deletion removes the file, chunks and embeddings.

**Learning focus:** embeddings, chunking, pgvector indexes, full-text search.

---

### Milestone 7: Grounded answers and projects

**Outcome:** answers use the user's documents and show where the information came from.

**Scope**
- Retrieval in the context builder, and attachments in the composer.
- Numbered citations with source preview.
- Projects that group chats, files and instructions.
- Folder import for Markdown.
- Retrieval evals. A local copy of technical Markdown or MDX, such as Codefarm's own lesson files, makes a good test corpus. It reads from disk and has no dependency on the website.

**Acceptance**
- Answers cite the correct document and location for the eval set.
- Invalid citation markers are removed.
- Retrieval stays within the project scope.
- An instruction hidden in a document does not change system behaviour in the injection test.

**Learning focus:** RAG quality, citation validation.

---

### Milestone 8: Controlled tools

**Outcome:** the assistant can use approved tools, visibly and safely.

**Scope**
- Registry, schema validation, policy and audit.
- Orchestrator-owned tool loop.
- Tool activity cards, and the approval flow.
- Calculator, time, model info and document search.
- A harmless demonstration tool that requires approval.

**Acceptance**
- Valid tool calls feed a final answer.
- Invalid arguments and forbidden tools are rejected and audited.
- Waiting for approval does not hold the inference permit.
- Rejection is handled gracefully by the model.
- Loops stop at their limits, and cancel works during tool execution.

**Learning focus:** tool calling, why local-model reliability varies, human-in-the-loop design.

---

### Milestone 9: Web search and MCP

**Outcome:** the assistant can use current information, and can connect to external tools through a standard protocol.

**Scope**
- SearXNG in Compose, plus search and page-reader tools.
- Web citations.
- MCP client with a server allowlist, integrated with the tool policy.

**Acceptance**
- A question about a recent event produces cited web results.
- Page reading blocks private addresses.
- A malicious test page cannot trigger an unapproved tool.
- An MCP tool appears in the registry and follows the same approval and audit path.

**Learning focus:** MCP, SSRF, indirect prompt injection.

---

### Milestone 10: Memory

**Outcome:** the assistant remembers what matters, under the user's control.

**Scope**
- Explicit memories and memory settings.
- Relevance-based retrieval.
- Candidate extraction with user approval.
- Provenance and global disable.

**Acceptance**
- A memory created in one conversation is used in another when relevant, and is left out when not.
- Users can inspect, correct, disable and delete memories.
- Extraction failure does not affect chat.
- Temporary chats create no memories.

**Learning focus:** memory lifecycle, precision versus recall.

---

### Milestone 11: Assistants

**Outcome:** purpose-built assistants make the product more than a generic chat box.

**Scope**
- Assistant definitions and picker.
- User-defined assistants with instructions, default model and tool policy.
- **Tutor:** guides with hints and questions rather than giving answers straight away.
- **Interview Coach:** runs a system-design or low-level-design interview and gives structured feedback, with Mermaid diagrams.
- Prompt-level evals for each built-in assistant.

**Acceptance**
- Assistant behaviour passes its eval scenarios.
- An assistant cannot exceed its tool policy.
- Mermaid output renders safely, and invalid diagrams fail gracefully.

**Learning focus:** prompt design, behaviour evaluation.

---

### Milestone 12: Local operations

**Outcome:** the app can be observed, recovered and trusted over time.

**Scope**
- Traces and dashboards through `grafana/otel-lgtm`.
- A usage view in Settings.
- Backup and restore scripts for Postgres and files.
- Account data export and deletion.
- Dependency scanning and a self-review against section 17.

**Acceptance**
- One generation can be followed from request to model call in a trace.
- A restore is tested on a clean Compose stack.
- Account deletion removes all derived data.

**Learning focus:** OpenTelemetry, recovery.

---

### Extensions

Each of these is independent and is planned when reached.

| Extension | Notes |
|---|---|
| Artifacts panel | Side-by-side code and documents, sandboxed preview |
| Code execution | Isolated container, no network, resource limits |
| Image input | Requires a vision-capable model. `message_attachments` and typed parts are ready for it |
| Voice | Local speech-to-text and text-to-speech |
| Deep research | A bounded multi-step agent over web search and documents, with persistent task state |

---

## 21. Repository layout

```text
codefarm-ai-chat/
├── codefarm-ai-frontend/     # Vite + React + TypeScript, mock API in src/mocks/
├── codefarm-ai-backend/      # Spring Boot application
├── infrastructure/
│   └── local/
│       ├── compose.yaml
│       └── searxng/
├── evals/                    # Scenarios and reports
├── scripts/                  # Backup, restore, benchmark
├── docs/
│   ├── architecture/         # This document lives here after Milestone F0
│   ├── adr/
│   ├── api/                  # openapi.yaml and the SSE event schema
│   └── operations/
├── AGENTS.md                 # Instructions for coding agents
├── .env.example
└── README.md
```

Starting point for Compose. Later services are added by the milestone that needs them.

```yaml
services:
  postgres:
    image: pgvector/pgvector:0.8.7-pg18
    ports: ["127.0.0.1:${POSTGRES_PORT:-5433}:5432"]
    environment:
      POSTGRES_DB: codefarm_ai
      POSTGRES_USER: ${POSTGRES_USER}
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}
    volumes:
      - postgres-data:/var/lib/postgresql
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U $$POSTGRES_USER -d codefarm_ai"]
      interval: 5s
      retries: 10

volumes:
  postgres-data:
```

---

## 22. Architecture decisions to record

| ADR | Decision |
|---|---|
| 001 | Local-only learning scope, Docker for infrastructure, native Ollama |
| 002 | Modular monolith with enforced module boundaries |
| 003 | Spring MVC and virtual threads rather than WebFlux |
| 004 | PostgreSQL with Spring Data JDBC, rather than JPA |
| 005 | Hybrid retrieval with pgvector and PostgreSQL full-text search |
| 006 | `LLMGateway` boundary and native Ollama API |
| 007 | Spring AI `ChatModel` and an orchestrator-owned tool loop |
| 008 | Generations independent of HTTP, with resumable SSE |
| 009 | Message tree and typed content parts |
| 010 | Postgres job queue instead of Redis |
| 011 | Local session authentication |
| 012 | SeaweedFS behind `ObjectStorage` |
| 013 | Fixed `num_ctx` per model and 16K default |
| 014 | Frontend first against a contract-driven MSW mock |
| 015 | Client-managed SSE reconnection with a `lastEventId` query parameter |
| 016–019 | Contract and UI decisions made during Phase B |
| 020 | Replacing the mock one feature at a time |
| 021 | One answer at a time, with a short line |
| 022 | Chat search with Postgres full-text search, by the start of words |
| 024 | Context engine: weighted token estimates, summaries per branch, truncation signatures |
| 025 | Grounded answers: scopes from the row, passages as delimited data, citations checked twice |
| 026 | Web tools behind an address check in the resolver, and MCP servers from a file |
| 027 | Memory saved by the server, found by meaning, suggested for approval |
| 028 | Assistants as a prompt layer and a tool policy, diagrams drawn strictly |

Each ADR records the context, options considered, decision, consequences, and what would justify revisiting it.

---

## 23. Working with AI coding tools

For each milestone:

1. Give the agent this document's relevant sections and the ADRs.
2. Implement one vertical slice at a time, with tests and migrations.
3. Review boundaries, failure handling and authorization yourself. The learning is in this step.
4. Run the app and walk through the user journey.
5. Update the docs and ADRs with what was learned.

Do not ask an agent to generate the whole platform in one pass. Keep `AGENTS.md` and the README good enough that the project can be built, run and debugged without conversation history.

---

## 24. Deferred and open items

### Deferred until there is a reason

| Item | What would bring it back |
|---|---|
| Integration with codefarm.in (shared login, branding, cohort or ebook entitlements, quizzes and roadmaps) | A decision to offer this to learners |
| Public hosting, rate limits, quotas, moderation, data-protection compliance | Same decision. Requires a launch-hardening milestone first |
| Hosted or rented GPU inference, vLLM | A public launch, or local models proving inadequate. Add it as a second `LLMGateway` adapter |
| Redis | A measured need that Postgres cannot meet |
| Automatic model routing | Benchmarks showing a clear policy |
| Word search with `simple` next to `english` (planned for the Milestone 7 eval) | Questions with identifiers that stemming breaks. Needs a second search column |
| Headings inside a passage, for more precise citation locations | The retrieval eval: the right section was named in 3 of 7 answers |
| Rewriting a follow-up question before searching | Follow-ups such as "and the second one?" failing in the eval |

### Open items

- An earlier shared ChatGPT conversation (https://chatgpt.com/share/6af360f0-b630-83e8-ae15-379bb9c4fc66) was never merged into this plan, because its contents were not accessible. Any unique decisions in it are not reflected here.

---

## 25. References

Use official documentation as the source of truth, and check current versions when starting a milestone.

- Spring AI: https://docs.spring.io/spring-ai/reference/
- Spring AI upgrade notes: https://docs.spring.io/spring-ai/reference/upgrade-notes.html
- Spring AI tool calling: https://docs.spring.io/spring-ai/reference/api/tools.html
- Spring AI Ollama: https://docs.spring.io/spring-ai/reference/api/chat/ollama-chat.html
- Spring Boot: https://spring.io/projects/spring-boot
- Ollama API: https://github.com/ollama/ollama/blob/main/docs/api.md
- pgvector: https://github.com/pgvector/pgvector
- PostgreSQL: https://www.postgresql.org/docs/
- SeaweedFS: https://github.com/seaweedfs/seaweedfs
- SearXNG: https://docs.searxng.org/
- Model Context Protocol: https://modelcontextprotocol.io/
- React: https://react.dev/
- TanStack Query: https://tanstack.com/query/latest
- OpenTelemetry: https://opentelemetry.io/docs/

---

## Guiding principle

**Build one reliable capability at a time, understand why it works, and write down what was learned.** The application owns the experience, state, context, retrieval, tools and safety. Local models are replaceable components underneath it.
