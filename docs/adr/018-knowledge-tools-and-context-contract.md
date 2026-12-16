# ADR 018: Documents, approvals and the context manifest in the contract

**Status:** accepted · 2026-12-15

## Context

Milestone F3 builds the screens for projects, files, citations, tools and the Under the hood panel. The server side arrives in Milestones 5 to 9. As before, the contract comes first, and the mock has to be able to reach every state in the mockups.

Four questions needed an answer before any UI code: how the browser follows a file being processed, whether a user may change what a tool is about to do, what "matches the generation metadata" means for the Under the hood panel, and how `[1]` in an answer becomes a source.

## Decision

**Contract additions** (all in `docs/api/openapi.yaml`, with contract tests):

| Endpoint or schema | Behaviour |
|---|---|
| `/projects`, `/projects/{id}` | List, create, read, update, delete. Deleting a project keeps its chats and moves its files to the library. |
| `/documents`, `/documents/{id}` | Multipart upload, list (optionally by project), read, delete. `409` for a name already used in the project, `413 FILE_TOO_LARGE`, `415 UNSUPPORTED_FILE_TYPE`. |
| `POST /documents/{id}/reprocess` | Retry a failed file. `409` if it hasn't failed. |
| `GET /conversations?projectId=` | A project's chats, with a one-line `preview`. |
| `ApproveToolRequest` | Optional edited `arguments` on approve. The keys must match the request and no value may be empty, otherwise `400`. |
| `attachmentIds` on send, `AttachmentPart` | Files sent with a message. `409 ATTACHMENT_NOT_READY` while one is still processing. |
| `Document.scope` | `chat`, `project` or `library`: which chats may use the file. |
| `Generation` | Gains `contextManifest`, `promptVersion`, `options` and `truncation`. |
| `ToolCallPart`, tool events | `results` on completion, and the final `arguments` on `tool_call_started`. |

**Where a file is added decides who can use it.** A file attached in a chat belongs to that chat and is deleted with it. A project file serves every chat in the project. A file added on the Documents page is in the library and serves every chat. The first version of F3 had no rule for files outside a project, which made the Documents page hard to explain.

**Attachments are uploaded before the message is sent.** The file is uploaded with `forChat`, the browser waits until it is `ready`, and the send names it in `attachmentIds`. This also works for a new chat, which doesn't exist until its first message. The server binds the file only when it accepts the send, and deletes files that were never sent after 24 hours. The message stores the file's name as a typed `attachment` part, so it still reads correctly after the file is deleted.

**File status is polled, not streamed.** The client refetches the list every second, only while a file is `processing`. Processing takes seconds to minutes, nobody needs word-by-word updates, and polling survives a refresh with no resume logic.

**The server decides when an approval expires.** The browser's countdown only displays `expiresAt`. Edited arguments are validated by the server and echoed on `tool_call_started`, so the stream shows what really ran, not what was first asked.

**The context manifest is stored with the generation.** The panel displays it and never recomputes it. (Since Milestone 5, [ADR 024](024-context-engine.md) decides when `truncation` is suspected.) `truncation` is `suspected` when Ollama counts fewer than 80% of the estimated prompt tokens, because Ollama doesn't report an error when it cuts a prompt.

**Citations are a Markdown plugin.** A remark plugin turns `[n]` into a chip in text nodes only. Code is untouched, and a marker with no matching source stays as plain text.

## Consequences

- Milestones 5 to 9 have a finished contract and tests to implement against.
- Polling costs one request a second per open files view while something is processing.
- Deleting a file leaves earlier quotes in answers, because citations are stored with the message. The preview says the file has been deleted.
- Deleting a project makes its files available to every chat. The confirmation says so.
- Retrieval in Milestone 7 must filter by scope on the server. The UI only displays it.
- Images can use the same `attachment` part later. They would go to a vision model directly instead of being split into chunks.
- The 80% threshold is a guess until it meets a real tokenizer.

## Revisit if

- Many files are processed at once, or several clients watch them. Then push status changes over SSE.
- Real estimates are off by more than 20%. Then tune the threshold in Milestone 5.
- Tools gain nested arguments that people need to edit. The approval form only edits text values.
