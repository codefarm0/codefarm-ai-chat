# Show Your Work: Files, Tools and Looking Under the Hood

*Milestone F3 of Codefarm AI: projects, file upload with live status, attachments in chats, citations you can open, tool activity and approvals, and a panel that shows what the model was actually given.*

**Status:** done · 2026-12-15 · [Milestone tracker](../MILESTONES.md) · [ADR 018](../adr/018-knowledge-tools-and-context-contract.md)

---

## Introduction

After [F2](F2-chat-experience.md) the chat experience was complete, but every answer still asked for trust. Where did this claim come from? What did the assistant just do? Why did it forget what I said earlier?

F3 answers those questions on screen:

- **Projects** group chats, files and instructions.
- **Files** upload with live processing status, clear failures, and Retry.
- **Attachments** send files with a message, for that chat only.
- **Citations** are chips in the text that open the quoted passage.
- **Tool cards** show what ran, with its results. A tool that changes data waits for **approval**.
- **Under the hood** shows how the context window was spent, the timings, and whether the prompt was cut.

It's all still browser code against the mock. The server side is Milestones 5 to 9, and its contract is now written and tested.

---

## The big picture

```mermaid
flowchart LR
    subgraph Screens["Screens"]
        direction TB
        PP["ProjectPage<br/>chats, files, instructions"]
        DP["DocumentsPage"]
        Chat["ChatPage"]
    end
    subgraph Parts["Parts of an answer"]
        direction TB
        TC["ToolCard"]
        AC["ApprovalCard"]
        CC["Citation chips"]
        IN["Under the hood"]
    end
    Reducer["accumulate.ts<br/>one reducer"]
    Contract[("openapi.yaml")]
    Mock["MSW mock<br/>documents, manifest, scenarios"]

    PP -- poll while processing --> Mock
    DP -- poll while processing --> Mock
    Chat --> TC
    Chat --> AC
    Chat --> CC
    Chat --> IN
    Mock -- SSE events --> Reducer --> Chat
    IN -- GET generation --> Mock
    Contract -. contract tests .-> Mock

    classDef screen fill:#DBEAFE,stroke:#2563EB,color:#1E3A8A
    classDef part fill:#EDE9FE,stroke:#7C3AED,color:#4C1D95
    classDef logic fill:#DCFCE7,stroke:#16A34A,color:#14532D
    classDef data fill:#FEF3C7,stroke:#D97706,color:#78350F
    class PP,DP,Chat screen
    class TC,AC,CC,IN part
    class Reducer logic
    class Contract,Mock data
```

---

## Step 1: Contract first

| Addition | Why |
|---|---|
| `/projects` and `/documents` | Create, read, update and delete, plus multipart upload and `reprocess` |
| `attachmentIds` on send, an `attachment` message part, `Document.scope` | Files in a chat, and who can use them |
| `projectId` filter and `preview` on the chat list | The project page |
| Optional `arguments` on approve | Approve with changes |
| `results` on tool calls | Tool cards that list pages and passages |
| `contextManifest`, `promptVersion`, `options`, `truncation` on `Generation` | Under the hood |

Deleting a project **keeps** its chats and files. A project is a grouping, and removing a grouping shouldn't destroy work. The files move to the library, where every chat can use them, and the confirmation says so.

---

## Step 2: Files that report their own progress

```mermaid
stateDiagram-v2
    direction LR
    [*] --> Queued: upload accepted
    Queued --> Extracting
    Extracting --> Chunking
    Chunking --> Embedding
    Embedding --> Ready
    Extracting --> Failed: no text found
    Embedding --> Failed: Ollama unreachable
    Failed --> Queued: Retry

    classDef work fill:#DBEAFE,stroke:#2563EB,color:#1E3A8A
    classDef ok fill:#DCFCE7,stroke:#16A34A,color:#14532D
    classDef bad fill:#FEE2E2,stroke:#DC2626,color:#7F1D1D
    class Queued,Extracting,Chunking,Embedding work
    class Ready ok
    class Failed bad
```

The browser **polls** once a second, and only while something is processing. Streaming would add resume logic for updates nobody reads word by word.

The mock has no timers here. Progress is a **function of elapsed time**, worked out whenever a file is read. That makes it easy to test, and it continues through a page refresh as a server job would.

Files are checked twice. The browser checks extension and size, for an immediate answer. The server checks again, and looks at the content: a text file renamed to `.pdf` is refused because it doesn't start with `%PDF-`. In a mixed batch, each refused file explains itself while the good ones carry on.

A screen reader hears "my-notes.md is ready", not every percentage.

### Where you add a file decides who can use it

| Added in | Scope | Which chats can use it |
|---|---|---|
| A chat | `chat` | That chat only. Deleted with the chat |
| A project | `project` | Every chat in the project |
| The Documents page | `library` | Every chat |

The Documents page lists all three, with a link to the project or chat each file belongs to. Files in temporary chats are left out.

### Attaching a file to a message

```mermaid
sequenceDiagram
    autonumber
    participant U as You
    participant B as Browser
    participant S as Server

    U->>B: choose, drop or paste a file
    B->>S: upload (forChat)
    S-->>B: 201, processing
    loop every second
        B->>S: status?
    end
    Note over U,B: you can keep typing, Send waits
    S-->>B: ready
    U->>B: Send
    B->>S: message + attachmentIds
    S->>S: check, then bind the files to this chat
    S-->>B: 202, the answer streams
```

Uploading **before** sending has two benefits. A bad file is found while you type, not after you press Send. It also works on the welcome screen, where the chat doesn't exist yet.

If the send is refused, the text **and** the files come back. If a file fails, Send stays off until you retry or remove it. A file that is uploaded and never sent is deleted after 24 hours.

The message stores the file's name, so an old conversation still makes sense after the file is gone.

---

## Step 3: Citations

The model writes `[1]`. A small **remark plugin** turns that into a chip, working on the parsed Markdown tree rather than the raw string. This gives three rules almost for free:

- `[1]` inside code stays code.
- `args[1]` isn't a citation, because the marker is stuck to a word.
- `[7]` with no source number 7 stays as text. A chip that opens nothing would look like evidence.

Clicking a chip shows the file, page and quoted passage, or the web page with a link. If the file has since been deleted, the quote is still there and the preview says so.

---

## Step 4: Tools, and asking first

Reading tools run on their own and leave a card: *Searched the web · "kafka cooperative sticky assignor" · 3 results · 1.2 s*. A failed tool shows its reason, and the answer continues without it.

Tools that change data stop and ask:

```mermaid
sequenceDiagram
    autonumber
    participant M as Model
    participant S as Server
    participant U as You

    M->>S: call save_note(title, content)
    S->>U: approval required, expires in 5:00
    Note over M,S: the generation is paused
    alt Approve, or approve with changes
        U->>S: approve (edited arguments)
        S->>S: validate, then run
        S->>U: tool_call_started with the final arguments
    else Reject
        U->>S: reject
        S->>M: "the user said no"
    else Nobody answers
        S->>S: deadline passes
        S->>M: "the request expired"
    end
    M->>U: the answer continues and completes
```

The details that matter:

- **The server owns the deadline.** The countdown is only a display, so a wrong clock or a sleeping laptop can't approve or expire anything.
- **The stream reports what ran.** Edited arguments come back on `tool_call_started`, so the card shows your title, not the model's.
- **Focus goes to the card, not to Approve.** A stray Enter can't approve a write.
- **Escape while editing leaves the form.** Elsewhere Escape stops the answer, so the card has to catch it.
- **The message box is replaced** by "Waiting for your decision", with Cancel answer.
- **A refresh loses nothing.** The pending approval is rebuilt from the event log, with its original deadline.

---

## Step 5: Under the hood

Every answer has a button that opens its **context manifest**: what went into the prompt, layer by layer, and how many tokens each took. The Timing tab splits the total into waiting, reading the prompt and writing. The Sources tab lists citations.

The panel **displays** the stored manifest and never recalculates it. A panel that did its own arithmetic could be wrong in a way nobody would notice. The Playwright test reads the generation from the API and compares every number on screen with it.

The most useful line is the truncation check. Ollama doesn't report an error when a prompt is longer than its window. It drops the start, and the model appears to forget. If Ollama counts fewer than 80% of the tokens we estimated, the panel says the prompt was probably cut.

On wide screens the panel sits beside the chat. Below 1280 px it's a sheet that traps focus and gives it back on closing.

---

## What the screenshots caught

The tests were green on these screens, but screenshots still showed four layout problems:

1. The mock toolbar covered **Cancel answer** at 1280 px.
2. The context button sat 2 px higher than the menu beside it.
3. The highlight around the inspected answer left a white gap between its fill and its border.
4. A long chat list squashed the Documents link to half its height.

None of them would fail a test, because Playwright scrolls or waits its way to a button, and no assertion looks at alignment.

---

## How to run and test

You need Node 22+ and pnpm 10 (`corepack enable`).

```bash
pnpm install
pnpm dev                 # http://localhost:5173, mock API on
```

The flask button opens the mock toolbar, where you pick a scenario. A short tour:

1. **Project.** Open *Spring AI deep dive*. One file is processing, one has failed, two are ready. Wait, and the third becomes ready.
2. **Upload.** Drop a Markdown file. Then try a `.docx`, and a file with `scan` in its name.
3. **Retry.** In the toolbar tick *Ollama not running* and upload a file. It fails while embedding. Untick it and press Retry.
4. **Attach.** In any chat press the paperclip, or drop a Markdown file on the page. Send once it's ready, then find the file on the Documents page.
5. **Citations.** Open *Owning the tool-calling loop* and click a numbered chip.
6. **Approval.** Choose *Tool needs approval* and send a message. Press *Edit first*, change the title, and approve.
7. **Expiry.** Choose *Tool approval expires (5 s)*, send, and wait.
8. **Under the hood.** Open *Kafka consumer rebalancing* and press the layers button under the answer. Then try the *Prompt cut by Ollama* scenario.
9. **Move a chat.** Use a chat's **⋯** menu, then *Move to project*.

Tests:

```bash
pnpm check               # types, 137 unit + contract tests
pnpm e2e                 # 56 journeys × desktop and Pixel 7 = 108 runs (4 skipped by design)
pnpm build               # production build
```

| Layer | New in F3 |
|---|---|
| Unit | Document stages and failures, upload checks, announcements, citation markers, tool wording, context bar, timing phases, relative dates |
| Contract | Projects, documents (including 409, 413, 415), reprocess, attachments and scopes, approval with edited arguments, context manifest, new scenarios |
| End to end | Every file status, refused files, Ollama down then Retry, refresh while processing; create, edit and delete a project, move a chat; attach, drop, failed and refused attachments, edit keeps files; citation preview and deleted file; tool results and failure; approve with changes, reject, expiry, cancel, refresh while waiting; panel compared with the API, truncation warning |

The suite ran three times in a row (324 runs) with no failures.

### Where things live

```text
codefarm-ai-frontend/src/features/projects/   ProjectPage, ProjectDialog, useProjectActions
codefarm-ai-frontend/src/features/documents/  FilesPanel, DocumentsPage, describe, useDocumentActions
codefarm-ai-frontend/src/features/inspector/  Inspector, InspectorPanel, describe, store
codefarm-ai-frontend/src/features/chat/       ToolCard, ApprovalCard, Citations, tools, markdown/citations
codefarm-ai-frontend/src/components/          ConfirmDialog, ui/popover, ui/tabs, ui/dialog (+ sheet)
codefarm-ai-frontend/src/mocks/               documents.ts (pipeline), manifest.ts (context manifest)
docs/adr/018-…                                the decisions above
```

---

## Known limits

- **Processing is simulated.** No text is extracted, and answers "from your files" are fixed text.
- **Project instructions don't change the mock's answers.** They only appear as a layer in the manifest.
- **Images can't be attached yet.** They need a vision model, and the plan lists them as a later extension. The app says so when you try.
- **Scopes aren't enforced on answers yet.** The mock doesn't search files. Retrieval in Milestone 7 has to filter by scope.
- **Attachments can't be changed while editing a message.** The new version keeps the original files.
- **A project's own start box has no paperclip.** Attach once the chat is open, or add the file to the project.
- **Unsent attachments are lost on a refresh,** like unsent text.
- **There's no list of available tools.** `GET /tools` is Milestone 8.
- **Only text arguments can be edited** before approving.
- **A file can't be moved between projects.** Delete it and upload it again.
- **Dropping files on the Files panel isn't covered by a test.** Dropping on a chat is.
- **Uploads show no percentage,** only "Uploading…".
- **Saved mock data was reset.** The format changed, so chats created in an F2 browser session are gone.
- **The bundle grew to 808 kB (247 kB gzipped)** from 735 kB (229 kB).
- **Still no ESLint.**

---

## Interview takeaways

### Concepts to know

- **Human in the loop:** the generation pauses, the request has a deadline, and approve, reject and expiry all lead to a finished answer.
- **Context manifest:** a stored record of what was sent to the model, for debugging and for trust.
- **Silent truncation:** local runtimes may cut a prompt without an error. Compare estimated and counted tokens.
- **Polling or streaming:** choose by how often the value changes and what a reconnect costs.
- **Validate twice:** in the browser for speed, on the server for safety, and by content rather than by extension.
- **Scope data by where it was added,** and write the rule into the contract, so privacy isn't left to the UI.
- **Transform the syntax tree, not the string,** when adding behaviour to Markdown.

### Questions you might be asked

| Question | Short answer |
|---|---|
| How do you stop an agent doing something harmful? | Tools that write need approval. The server validates the arguments, enforces the deadline, and records what ran. The UI is never the safeguard. |
| What if the user never answers? | The server expires the request and tells the model, which finishes the answer without the tool. |
| Why poll for document status when chat uses SSE? | Status changes every few seconds and the latest value is all that matters. Polling needs no resume logic and stops when nothing is processing. |
| How do you know the model saw the whole prompt? | Estimate before sending and compare with the runtime's count. A large shortfall means it was cut. |
| How do you attach a file to a chat that doesn't exist yet? | Upload it unbound, then bind it when the first message is accepted. Clean up files that are never sent. |
| What happens to citations when a file is deleted? | The quote is stored with the message, so it stays. The preview says the file is gone. |
| How do you avoid false citations in the UI? | A marker becomes a chip only if it matches a source attached to that answer, and never inside code. |

### Talking points

- "Approve, reject and expire are three paths to the same place: a completed answer. Each has an end-to-end test."
- "The Under the hood test compares the screen with the API response, so the panel can't drift from the data."
- "Green tests didn't mean finished. Screenshots found a toolbar covering a button."

---

## Conclusion

F3 makes the assistant explain itself. Claims link to passages, actions are visible and the risky ones ask first, and anyone can check what the model was given. The contract now covers documents, tools and context, with tests the real server must pass.

**Next: F4, Personalisation UI.** Settings, memory and assistants, the last frontend milestone before the backend replaces the mock.
