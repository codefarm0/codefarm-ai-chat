# Milestones

Progress tracker for Codefarm AI. Full scope and acceptance criteria for each milestone are in [section 20 of the plan](architecture/codefarm-ai-architecture-and-build-plan.md#20-delivery-plan). UX mockups: https://claude.ai/artifact/CeE6FwacHZ7GDgxvXZsnCw

**Status key:** ⬜ not started · 🟨 in progress · ✅ done

A milestone is done when its outcome works end to end, tests pass (including failure paths), ownership checks exist for anything new, docs are updated, and its milestone doc in [`milestones/`](milestones/) explains what changed and how to run and test it.

## Phase A: Design

| | Milestone | Outcome | Notes |
|---|---|---|---|
| ✅ | UX mockups | Agreed screens and states | 9 screens + Sidebar component |

## Phase B: Frontend, against the mock API

| | Milestone | Outcome | Notes |
|---|---|---|---|
| ✅ | F0 Web foundation and API contract | Running web app with tokens, typed client, mock backend | [Doc](milestones/F0-web-foundation.md). 33 unit/contract + 10 e2e tests. ADR 015 |
| ✅ | F1 Chat core | Main chat screen streams from the simulator | [Doc](milestones/F1-chat-core.md). 54 unit/contract + 20 e2e tests. ADR 016 |
| ✅ | F2 Chat experience | Search, rename, branches, model picker, auth screens, mobile | [Doc](milestones/F2-chat-experience.md). 87 unit/contract + 59 e2e tests. ADR 017 |
| ✅ | F3 Knowledge and tools UI | Projects, documents, citations, tools, Under the hood | [Doc](milestones/F3-knowledge-and-tools.md). 137 unit/contract + 108 e2e tests. ADR 018 |
| ✅ | F4 Personalisation UI | Settings, memory, assistants | [Doc](milestones/F4-personalisation.md). 160 unit/contract + 138 e2e tests. ADR 019 |

## Phase C: Backend, replacing the mock feature by feature

| | Milestone | Outcome | Notes |
|---|---|---|---|
| ✅ | 0 Foundation | Compose, Spring Boot skeleton, contract tests, health | [Doc](milestones/M0-foundation.md). 24 backend + 166 web + 140 e2e tests. ADRs 001–004, 020 |
| ✅ | 1 Accounts and conversations | Login, persisted chats, stubbed reply that streams | [Doc](milestones/M1-accounts-and-conversations.md). 54 backend + 172 web + 140 mock e2e + 12 real e2e tests. ADRs 008, 009, 011 |
| ✅ | 2 Streaming assistant | Real Ollama answers, stop, retry, one answer at a time | [Doc](milestones/M2-streaming-assistant.md). 75 backend + 172 web + 140 mock e2e + 20 real e2e tests. ADRs 006, 021 |
| ✅ | 3 Everyday chat experience | Sidebar actions, search, job queue, titles | [Doc](milestones/M3-everyday-chat.md). 109 backend + 174 web + 140 mock e2e + 30 real e2e tests. ADRs 010, 022 |
| ✅ | 4 Branching and model controls | Edit/regenerate siblings, model picker, settings, feedback | [Doc](milestones/M4-branching-and-model-controls.md). 129 backend + 174 web + 140 mock e2e + 42 real e2e tests. ADR 023 |
| ✅ | 5 Context engine | Budgets, summaries, context manifest | [Doc](milestones/M5-context-engine.md). 150 backend + 174 web + 140 mock e2e + 46 real e2e tests. ADR 024 |
| ✅ | 6 Documents pipeline | Upload, extraction, embeddings, hybrid search | [Doc](milestones/M6-documents-pipeline.md). 180 backend + 176 web + 142 mock e2e + 52 real e2e tests. ADRs 005, 012 |
| ✅ | 7 Grounded answers and projects | Citations, projects, retrieval evals | [Doc](milestones/M7-grounded-answers-and-projects.md). 197 backend + 181 web + 144 mock e2e + 58 real e2e tests. ADR 025 |
| ✅ | 8 Controlled tools | Registry, tool loop, approvals | [Doc](milestones/M8-controlled-tools.md). 231 backend + 182 web + 144 mock e2e + 64 real e2e tests. ADR 007 |
| ✅ | 9 Web search and MCP | SearXNG, page reader, MCP client | [Doc](milestones/M9-web-search-and-mcp.md). 278 backend + 182 web + 146 mock e2e + 72 real e2e tests. ADR 026 |
| ✅ | 10 Memory | Explicit and suggested memories, under user control | [Doc](milestones/M10-memory.md). 300 backend + 183 web + 146 mock e2e + 80 real e2e tests. ADR 027 |
| ✅ | 11 Assistants | Tutor, Interview Coach, custom assistants | [Doc](milestones/M11-assistants.md). 314 backend + 188 web + 152 mock e2e + 86 real e2e tests. ADR 028 |
| ⬜ | 12 Local operations | Tracing, backups, data export and deletion | Next |

## Current milestone: 12 Local operations

Scope and acceptance: [section 20 of the plan](architecture/codefarm-ai-architecture-and-build-plan.md#20-delivery-plan). Checklist to be written when it starts.

<details>
<summary>11 Assistants checklist (done)</summary>

- [x] `assistants` table with Tutor and Interview Coach as versioned prompt files; chats and answers record their assistant
- [x] `/assistants`: list, create, read, change and delete your own; built-ins can't be changed; another user's are never found
- [x] The assistant as a layer of the system prompt, and in `promptVersion`; your own instructions marked as yours
- [x] Model from the request, then the assistant, then the user; switching assistants keeps the chat's model
- [x] Tool policy: only allowed tools offered, a call outside it refused with `NOT_ALLOWED` and audited
- [x] Mermaid drawn in strict mode with text labels and sanitised; broken or long diagrams shown as code with a note
- [x] `assistants` real in `pnpm dev:hybrid` and `pnpm e2e:real`; the mock reads the server's prompt files
- [x] `pnpm eval:assistants`: five scenarios, the server's prompts, one model by default
- [x] ADR 028; milestone doc `milestones/M11-assistants.md`

</details>

<details>
<summary>10 Memory checklist (done)</summary>

- [x] Contract: `/memories` was already in it; the rules for "Remember that…", secrets and `save_memory` cards written down
- [x] `memories` table with provenance that outlives its chat, one memory per text, a vector once used
- [x] "Remember that…" saved by the server without the model; refused in temporary chats, with the switch off, and for secrets
- [x] Relevance by `nomic-embed-text` similarity with a measured threshold, a budget and a word fallback; paused memories and suggestions never used
- [x] `extract_memory_candidates` from the user's message only, when it is about the writer; grounded, no secrets or special categories, no repeats
- [x] Inspect, add, correct, pause, resume, accept, dismiss, delete one and all; the global switch
- [x] `memories` real in `pnpm dev:hybrid` and `pnpm e2e:real`; the mock follows the same rules
- [x] `pnpm eval:memory`: thresholds, and two models' suggestions
- [x] ADR 027; milestone doc `milestones/M10-memory.md`

</details>

<details>
<summary>9 Web search and MCP checklist (done)</summary>

- [x] Contract: `GET /tools` and `ToolInfo`; web citations and tool cards were already in it
- [x] SearXNG in Compose with JSON on; `web_search` with citable results
- [x] `read_page`: address check in the resolver, redirects checked again, size, time and type limits, hidden text removed
- [x] Web sources cited by their address
- [x] MCP client from `mcp-servers.yaml` only, stdio and streamable HTTP; tools as `server__tool` through the same checks, approval and audit
- [x] Approvals after outside text say so; a page that asks for a tool can't run it unapproved
- [x] Settings → Tools; `tools` real in `pnpm dev:hybrid`
- [x] Stand-in web and MCP server for `pnpm e2e:real` and the eval; tests never start your own servers
- [x] `pnpm eval:tools` with web, injection and MCP questions
- [x] ADR 026; milestone doc `milestones/M9-web-search-and-mcp.md`

</details>

<details>
<summary>8 Controlled tools checklist (done)</summary>

- [x] Contract: the tool names; events, approve and reject were already in it
- [x] Spring AI only carries definitions; the loop is in `GenerationRunner`, 4 rounds with tools and 3 calls a round, then `tool_limit`
- [x] Unknown tools and arguments that don't fit the schema refused, recorded and explained to the model
- [x] `tool_executions` records every call, refused ones too; a restart ends pending ones
- [x] Approval leaves the model's line and joins it again; server-side expiry; atomic approve and reject; edited arguments checked again
- [x] Cancel interrupts a running tool and a wait for approval
- [x] Calculator, time, model info, document search (citable), and `save_note`, which asks first
- [x] Tools counted in the estimate; offered only to models that can use them
- [x] `tools` real in `pnpm dev:hybrid`
- [x] `pnpm eval:tools` on two models, eight questions
- [x] ADR 007; milestone doc `milestones/M8-controlled-tools.md`

</details>

<details>
<summary>7 Grounded answers and projects checklist (done)</summary>

- [x] Contract: `path` for folder imports; projects, attachments and citations were already in it
- [x] Projects with instructions; chats move in and out; deleting one keeps its chats and files
- [x] Scope from the row: chat, project or library, one rule for both searches
- [x] Attachments checked when sent; unsent chat files deleted after a day, a chat's files with the chat
- [x] Passages in a delimited block in the user's message; closing tags in files broken up
- [x] `citation` events while streaming; markers that match no source removed when saved, outside code
- [x] Folder import for Markdown and MDX, with paths as names
- [x] `projects` real in `pnpm dev:hybrid`
- [x] `pnpm eval:retrieval` on Codefarm lessons read from disk, with a decoy project, a hidden instruction and no-answer questions
- [x] ADR 025; milestone doc `milestones/M7-grounded-answers-and-projects.md`

</details>

<details>
<summary>6 Documents pipeline checklist (done)</summary>

- [x] Contract first: `GET /documents/search` and `STORAGE_UNAVAILABLE`
- [x] SeaweedFS in Compose behind `ObjectStorage`, tested against the real container
- [x] Upload checks size, content type and name; refused uploads store nothing
- [x] Text, Markdown and PDF, with headings and pages; damaged, protected and scanned files say why
- [x] Progress saved per batch; goes on after a crash; long files take turns with other jobs
- [x] Search by meaning and by words in one query; by words only while Ollama is down
- [x] Another user's passages never returned, shown by removing each filter on purpose
- [x] Deleting removes file, chunks and embeddings, also after the storage was down
- [x] Search screen on the Documents page; `documents` real in `pnpm dev:hybrid`
- [x] Short check with the real embedding model: 6 of 8 questions
- [x] ADRs 005 and 012; milestone doc `milestones/M6-documents-pipeline.md`

</details>

<details>
<summary>5 Context engine checklist (done)</summary>

- [x] `ContextBuilder` with budgets as shares of each model's window
- [x] Token estimates by kind of character, corrected with Ollama's counts
- [x] Summaries in the background, valid only on their own branch
- [x] Older messages left out only if a summary covers them, unless writing one fails
- [x] Manifest and prompt version stored with each answer, shown in Under the hood
- [x] Oversized messages refused with `CONTEXT_TOO_LARGE`
- [x] Versioned prompt files
- [x] First evaluation with a real model: `pnpm eval:context`, 7 of 9 facts
- [x] ADR 024; milestone doc `milestones/M5-context-engine.md`

</details>

<details>
<summary>4 Branching and model controls checklist (done)</summary>

- [x] Edit a message as a new version; the original keeps its follow-ups
- [x] Switch versions; the choice survives a refresh and is refused while answering
- [x] Change the model of a chat; default model for new chats
- [x] Custom instructions as a system message, counted in the context budget, checked with all four real models
- [x] Thumbs up or down on answers
- [x] Temporary chats deleted 24 hours after their last message
- [x] Change the display name
- [x] Reasoning apart from the answer and not sent back (done in Milestone 2, still tested)
- [x] `settings` real in `pnpm dev:hybrid`; usage and account data stay mocked until Milestone 12
- [x] ADR 023; milestone doc `milestones/M4-branching-and-model-controls.md`

</details>

<details>
<summary>3 Everyday chat experience checklist (done)</summary>

- [x] Rename, archive, restore, delete; deleting stops a running answer
- [x] Sidebar and archive load older chats 30 at a time
- [x] Full-text search over titles and all messages, the user's own only
- [x] Export to Markdown and JSON
- [x] Job queue: retries, dedupe, crash recovery, metrics at `/actuator/metrics/codefarm.jobs`
- [x] Titles written while the model is idle; an answer interrupts them
- [x] Titles checked with all four real models, a killed server and no Ollama
- [x] ADRs 010 and 022; milestone doc `milestones/M3-everyday-chat.md`

</details>

<details>
<summary>2 Streaming assistant checklist (done)</summary>

- [x] `OllamaGateway` on Spring AI; catalog options on every request, `num_ctx` confirmed through `/api/ps`
- [x] Stop closes the connection to Ollama and keeps the partial text; Ctrl+C does the same
- [x] Retry and Regenerate add a version beside the old one
- [x] One answer at a time, four waiting with their position, then `MODEL_BUSY`
- [x] Clear messages for Ollama down, model missing, silence and broken-off answers
- [x] Models that aren't installed are marked in the picker
- [x] Suspected prompt truncation recorded; long chats keep the newest messages that fit
- [x] Tests run the real adapter against a stand-in for Ollama
- [x] ADRs 006 and 021; milestone doc `milestones/M2-streaming-assistant.md`

</details>

<details>
<summary>1 Accounts and conversations checklist (done)</summary>

- [x] Register, sign in, sign out; sessions in Postgres; CSRF; Argon2id
- [x] Message tree with active leaf and versions, read with one recursive query
- [x] `POST` message: idempotent, one answer at a time, refused sends save nothing
- [x] Numbered events over SSE, resumable with `lastEventId`; final save before the last event
- [x] Answers cut off by a restart become `interrupted`
- [x] `GET /models` from a seeded catalog, `qwen2.5:7b` as default
- [x] A second user gets 404 on every endpoint with an id
- [x] `auth` and `chat` real in `pnpm dev:hybrid`; browser tests against Spring Boot (`pnpm e2e:real`)
- [x] ADRs 008, 009, 011; milestone doc `milestones/M1-accounts-and-conversations.md`

</details>

<details>
<summary>0 Foundation checklist (done)</summary>

- [x] Compose with Postgres and pgvector; data survives `down` and `up`; a container can reach Ollama
- [x] Spring Boot 4.1 on Java 25, virtual threads, Flyway, Spring Data JDBC
- [x] One package per feature with standard Spring layers, enforced by tests that were shown to fail
- [x] Contract tests: endpoints, error codes and responses against `openapi.yaml`
- [x] `GET /health` with database and Ollama status; request ids in logs and responses
- [x] Switch features from mock to real one at a time (`VITE_API_REAL`, `pnpm dev:hybrid`)
- [x] `MODEL_BUSY` in the contract, the mock and the tests
- [x] Plan updated: data model, API table, streaming moved into Milestone 1
- [x] Model benchmark: `qwen2.5:7b` becomes the default
- [x] ADRs 001–004 and 020; milestone doc `milestones/M0-foundation.md`

</details>

<details>
<summary>F4 checklist (done)</summary>

- [x] Contract first: settings, memories, assistants, usage, account export and deletion (ADR 019), with contract tests
- [x] Mock: relevant memories, "remember that…", suggestions, global switch, temporary-chat rule, assistant prompt, model and tool policy
- [x] Settings: Profile, Personalisation, Models, Usage, Data and export
- [x] Memory: suggestions, search, add, edit, pause, delete, delete all, global switch
- [x] Assistants: picker for new chats, change in an open chat, create, duplicate, edit, delete
- [x] React Hook Form and Zod, checked against the contract; unsaved changes ask first
- [x] Playwright at desktop and phone, including failure paths
- [x] Walkthrough of every mockup screen, with the gaps listed in the doc
- [x] Milestone doc `milestones/F4-personalisation.md`

</details>

<details>
<summary>F3 checklist (done)</summary>

- [x] Contract first: projects, documents, approval with edited arguments, tool results, context manifest (ADR 018), with contract tests
- [x] Mock: document pipeline with every status, duplicate, size and type refusals, new tool and truncation scenarios
- [x] Projects: create, edit, delete (chats and files kept), start a chat, move a chat in or out
- [x] Files: upload, live status, failure reasons, Retry, delete, on the project page and the Documents page
- [x] Attach files to a message (button, drop, paste); Send waits until they are ready; chat, project and library scopes
- [x] Citation chips with source preview, including deleted files
- [x] Tool cards with results and failures; web search results
- [x] Approval: approve, approve with changes, reject, expiry, cancel, refresh while waiting
- [x] Under the hood: context, timing, sources, truncation warning; side panel or sheet
- [x] Playwright at desktop and phone, including failure paths
- [x] Milestone doc `milestones/F3-knowledge-and-tools.md`

</details>

<details>
<summary>F2 checklist (done)</summary>

- [x] Contract first: search, export, active leaf, edit, feedback, `defaultModelId` on PATCH, temporary-chat rule (ADR 017), with contract tests
- [x] Mock: search across branches with snippets, Markdown and JSON export, branch switching to the deepest leaf, edit, feedback, temporary purge
- [x] Sidebar search with highlighted snippets; per-chat menu: rename, archive (with Undo), export, delete with confirmation
- [x] Archived chats page with Restore
- [x] Edit a message and regenerate an answer as new versions, with version switchers that survive a refresh, locked while generating
- [x] Model picker (desktop chip, phone subtitle) for new and existing chats; regenerate uses the chosen model
- [x] Reasoning panel as a disclosure, open while thinking; thumbs feedback with rollback
- [x] Temporary chat toggle, banner, hidden from list and search
- [x] Sign-in and registration screens, auth guard with safe `next`, sign-out that clears cached data
- [x] Phone layout: modal drawer with focus trap and return, model under the title
- [x] Keyboard shortcuts (`⌘K`, `Esc`, `Shift+Esc`, `Alt+↑/↓`, `/`, `?`) and a shortcuts dialog
- [x] Playwright at desktop and phone, including keyboard-only journeys and failure paths
- [x] Milestone doc `milestones/F2-chat-experience.md`

</details>

<details>
<summary>F1 checklist (done)</summary>

- [x] App layout and Sidebar matching the mockups (conversation list, new chat, runtime status)
- [x] Chat view: user and assistant messages, composer with send and Stop
- [x] Streaming store (Zustand) on `subscribeToGeneration` + `applyEvent`, frame-batched rendering
- [x] Safe Markdown with memoized blocks, code blocks with Shiki, no remote images
- [x] Every state on the System states mockup (queued, Ollama down, reconnecting, interrupted, stopped, too large)
- [x] Mock survives a page refresh mid-answer (persist mock db and generation progress), so refresh-resume can be tested
- [x] Playwright: send, stream, stop, retry, reconnect, refresh mid-answer
- [x] Replace the F0 Foundation page and Stream lab
- [x] Milestone doc `milestones/F1-chat-core.md`

</details>

<details>
<summary>F0 checklist (done)</summary>

- [x] Git and pnpm workspace, plan moved to `docs/architecture/`
- [x] Milestone tracker
- [x] Vite 8, React 19, TypeScript 5.9, Tailwind 4 tokens with dark theme, React Router, TanStack Query, Zustand
- [x] shadcn/ui configured (`components.json`, `cn`, Button); further components added per milestone
- [x] `docs/api/openapi.yaml` with the SSE event payloads
- [x] Types generated from the contract (`pnpm gen:api`)
- [x] MSW in-memory store and generation simulator with 11 scenarios and a toolbar
- [x] Vitest, Testing Library, Playwright (desktop + phone)
- [x] Acceptance: `pnpm dev` runs on mock data, `VITE_API_MOCK=false` switches it off, every simulator stream passes schema validation

</details>

## Log

| Date | Note |
|---|---|
| 2026-11-11 | Plan finalised, mockups published, F0 started |
| 2026-11-11 | F0 done. Found that Chromium drops `Last-Event-ID` behind a service worker; switched to client-managed reconnect with `?lastEventId=` (ADR 015, contract updated) |
| 2026-11-11 | Pinned TypeScript 5.9: TS 7 is not yet supported by openapi-typescript or typescript-eslint |
| 2026-12-01 | F1 done. Retry needed `POST /messages/{id}/regenerate` early: added to the contract first (ADR 016) |
| 2026-12-01 | Repeated e2e runs found a race: TanStack Query reused a thread load that started before the send. Fixed by cancelling it before refetching |
| 2026-12-13 | F2 done. Pulled search, export, branch switching, edit and feedback into the contract early (ADR 017). Adopted Radix for menus and dialogs |
| 2026-12-13 | Keyboard and phone runs found six focus and timing bugs that desktop mouse tests missed, including a stale closure in the shortcut handler and the drawer closing on a toast tap (Radix decides "outside" at the click on touch) |
| 2026-12-15 | F3 done. Projects, documents, approvals with edited arguments and the context manifest are in the contract (ADR 018). `GET /tools` stays in Milestone 8 |
| 2026-12-15 | Screenshots found three layout problems that a green test suite missed, including the mock toolbar covering Cancel answer. The toolbar button is now icon-only on desktop too |
| 2026-12-15 | Pulled chat attachments forward from Milestone 7 (UI and contract only). Documents is now a defined library that every chat can use. Image input stays a later extension |
| 2026-12-15 | F4 done, and with it Phase B. Settings, memories and assistants are in the contract (ADR 019). Usage and account data UI came forward from Milestone 12 because the Settings mockup shows them |
| 2026-12-15 | Repeated e2e runs found that the Mock interview starter skipped the coach if clicked before the assistants had loaded |
| 2026-12-15 | Milestone 0 done. Spring Boot serves `/health`, and the web app can use it while the rest stays mocked (ADR 020). Streaming of the stubbed reply moved from Milestone 2 to 1, because the finished UI needs it |
| 2026-12-15 | Benchmark: `qwen2.5:7b` replaces `llama3.1:8b` as the planned default. `llama3.1:8b` calls a tool even for "Thanks"; `deepseek-r1` doesn't use tools at all |
| 2026-12-15 | Renamed `apps/web` to `codefarm-ai-frontend` and `apps/api` to `codefarm-ai-backend`, so that each is recognisable when opened alone. The API contract stays shared in `docs/api/` |
| 2026-12-15 | Milestone 1 done. Accounts, chats and streaming are real in `pnpm dev:hybrid`; replies are stubbed. Startup recovery came forward from Milestone 2, because a restart would otherwise block a chat forever |
| 2026-12-15 | `regenerate` moves from Milestone 4 to 2: Milestone 2 promises Retry, and Retry uses it |
| 2026-12-15 | Using the real app showed that a failed Stop was silent. Fixed in the web app |
| 2026-12-15 | Milestone 2 done. Answers come from Ollama through Spring AI 2.0.3. The fake model is gone; tests use a stand-in that speaks Ollama's protocol |
| 2026-12-15 | Cancelling a `WebClient` stream doesn't close the connection with Java's own HTTP client, so the model kept writing. The adapter now uses Reactor Netty (ADR 006) |
| 2026-12-15 | Spring Boot stays on 4.1 and Spring AI on 2.0 for now, as decided in the plan. Both have newer releases |
| 2026-12-15 | Milestone 3 done. Rename, archive, delete, search and export are real. A job queue in Postgres names chats (ADR 010) |
| 2026-12-15 | `deepseek-r1` ignores `think: false`, so thinking models get more room for a title |
| 2026-12-16 | Milestone 4 done. Editing, switching versions, models, settings and feedback are real. The contract needed no change since F4 |
| 2026-12-16 | Screenshots with a real model found Cancel and Send on separate lines in the edit box on phones. Fixed |
| 2026-12-16 | `pnpm e2e` now starts its own server on port 5175. It used to share 5173, so a running `pnpm dev:hybrid` sent the mock tests to the real backend |
| 2026-12-17 | Milestone 5 done. Long chats go on with a summary. The evaluation with a real model found what the fake one couldn't: a 2-minute limit that ended healthy answers, and summaries that retold documents but dropped a deadline |
| 2026-12-17 | Checks with real models use a 6K window, because filling 16K takes this machine more than ten minutes |
| 2026-12-17 | Milestone 6 done. Files are stored in SeaweedFS, split, embedded and searched by meaning and by words |
| 2026-12-17 | Postgres ranks common words as high as rare ones. Weighting them took word search from 2 to 5 of 8 questions; the combined search stayed at 6 |
| 2026-12-17 | Until Milestone 7, `pnpm dev:hybrid` refuses files for chats and projects. They still work on the mock |
| 2026-12-18 | Searching a resume for "parrot" found something. Measured: an unrelated word scored as high as a real question, so no threshold can fix it. Passages found by meaning only are now labelled, with their similarity. Started [`explained/`](explained/README.md) for questions like this |
| 2026-12-18 | Milestone 7 done. Chats use their own files, their project's and the library, and cite them. Passages go into the user's message as delimited data, and markers that match no source are removed when the answer is saved (ADR 025) |
| 2026-12-18 | `pnpm eval:retrieval` on five Codefarm lessons: right file 7 of 7, right section only 3 of 7, because joined short sections keep the heading they share. The planted instruction was ignored, and "parrot" cited nothing |
| 2026-12-18 | Comparing the `english` and `simple` word search moved to the deferred list: it needs a second search column, and the eval found its identifiers either way |
| 2026-12-20 | M8 done. Spring AI 2 doesn't run tools in `OllamaChatModel`, so the loop is ours (ADR 007). `pnpm eval:tools`: both models picked the right tool or none 8/8; what went wrong was the passages added to every answer since M7, which leak into unrelated questions |
| 2026-12-24 | M9 done. The page reader checks addresses in its HTTP client's resolver, so DNS rebinding can't get past it (ADR 026). `pnpm eval:tools`: neither model followed a page's hidden instructions, but `llama3.1:8b` got worse with two more tools or one more line of instructions, and answered only "[1]" after the calculator; the M8 prompt and tools brought it back to 8/8 |
| 2026-12-29 | M10 done. "Remember that…" is recognised by the server, not the model, so only the user's words save memories (ADR 027). `pnpm eval:memory`: nomic-embed-text puts everything between 0.40 and 0.65; at 0.55, 5 of 9 related memories were found and 3 of 87 unrelated added, and unrelated questions got none. Suggestions: qwen2.5:7b 8/8, llama3.1:8b 5/8, and the server's rules catch two of llama's three mistakes |
| 2026-12-29 | M11 done. An assistant is a prompt layer after the general prompt, recorded in `promptVersion`, and its tool policy is enforced twice: tools outside it aren't offered, and a call by name is refused and audited (ADR 028). Mermaid is drawn in strict mode and sanitised, and falls back to code. `pnpm eval:assistants`: qwen2.5:7b 5/5, llama3.1:8b 4/5, whose feedback diagram didn't parse |
