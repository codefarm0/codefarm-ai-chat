# ADR 025: Grounded answers: scopes, delimited passages and checked citations

**Status:** accepted · 2026-12-18

## Context

Milestone 6 can find passages. Milestone 7 puts them into answers, and adds projects, which group chats, files and instructions. Three things can go wrong:

- **Scope.** A chat could use files it shouldn't see: another project's, or another chat's attachments.
- **Injection.** A file is text written by someone else. "Ignore earlier instructions" inside it must stay text.
- **Citations.** A small model writes `[7]` when it was given three passages, or cites a passage it didn't use.

## Decision

- **Scope comes from the row, not from a column.** A file sent in a chat (`for_chat`) belongs to that chat. Otherwise it belongs to its project if it has one, or else to the library. A chat uses its own files, its project's files and the library. The rule is one SQL fragment used by both halves of the hybrid search.
- **Deleting a project keeps its chats and files.** The foreign keys are `ON DELETE SET NULL`, so they move to "no project" and the library. File names are therefore unique per place in the application, under an advisory lock, not by a constraint that this move would break.
- **Chat files are short-lived.** A file uploaded for a message but never sent is deleted after a day. Deleting a chat deletes its files, through the `ConversationDeleted` event, published before the rows go.
- **Passages are data.** They go into the user's message, inside `<documents><document number="n" file="…" location="…">` tags, never into the system message. Closing tags inside a file are broken up, so a file can't end the block. The system message says once that the block is data, and only when there are passages.
- **Search is skipped when the chat can use no ready files**, so that a chat without files costs no embedding call. The passages of attached files come first; then the whole scope; then they are cut to a quarter of the window.
- **Citations are checked twice.** While the answer streams, a `citation` event is sent the first time a valid marker is complete, so that the chip appears with the sentence. When the answer ends, markers that match no passage are removed from the saved text. Code blocks and inline code are left alone: `args[1]` is not a citation.
- **The search uses the question alone.** A follow-up such as "and the second one?" finds little. Rewriting the question would need a model call before each answer.

## Consequences

- A cited passage is the one the model was given, but whether the sentence before the marker says what the passage says is not checked. The eval measures it on a small set.
- Removed markers can leave text that sounded as if it had a source.
- A project's instructions are the user's words, so they go into the system message. Files never do.

## Revisit if

The eval shows that follow-up questions often fail, which would justify rewriting the question first, or that the right passage is found but ranked too low, which would justify a reranker.
