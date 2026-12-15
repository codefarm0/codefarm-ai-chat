# ADR 017: Branching, search and export in the contract now, Radix for menus and dialogs

**Status:** accepted · 2026-12-13

## Context

Milestone F2 makes every conversation action work in the UI against the mock: search, rename, archive, delete, export, edit and regenerate with version switchers, the model picker, feedback, temporary chats, sign-in, mobile and keyboard shortcuts.

The plan's API table schedules the server side of these for Milestones 3 and 4. The frontend needs them now, and the rule is that the contract comes first.

F2 also adds the first menus and dialogs: a per-chat menu, rename and delete dialogs, the model picker, an account menu and a shortcuts dialog. The phone sidebar was a hand-made overlay with an Escape handler, and it had no focus trap.

## Decision

**Contract additions** (all in `docs/api/openapi.yaml`, with contract tests in `simulator.test.ts`):

| Endpoint | Behaviour |
|---|---|
| `GET /conversations/search?q=` | Every word must appear in the title or in any message on any branch. Each hit has a plain-text snippet and the id of the message that matched. Temporary chats are left out. Fewer than 2 characters gets `400`. |
| `GET /conversations/{id}/export?format=markdown\|json` | The active thread. Markdown has no reasoning and lists citations. JSON is `ConversationExport` (`version: 1`). `Content-Disposition` names the file. |
| `PUT /conversations/{id}/active-leaf` | Switch branch. The leaf becomes the deepest descendant of the chosen message, following the newest child at each level. `409` while a generation is active, `400` for a message from another chat. |
| `POST /messages/{id}/edit` | New user sibling, new assistant reply, new generation. Idempotent on `clientMessageId`. Same `400`, `409` and `413` rules as send. |
| `PUT /messages/{id}/feedback` | `up`, `down` or `null`. Answers only. |
| `PATCH /conversations/{id}` | Gains `defaultModelId`, with `MODEL_NOT_FOUND` for an unknown model. An empty patch or an empty title is now `400`. |

**The temporary-chat rule is written into the contract:** a temporary chat is left out of the list and search, creates no memories, and is deleted 24 hours after its last activity. The mock runs the purge on start and on each list or search. The server will run it as a scheduled job.

**Regenerate uses the conversation's current model.** The client sends `modelId` on regenerate, so "pick a model, then Regenerate" answers with the new model. Model identity stays on every answer.

**UI primitives come from Radix** (`radix-ui`, styled in the shadcn/ui pattern already set up in F0): `DropdownMenu` for menus and the model picker, `Dialog` for dialogs and the phone drawer. Radix provides focus traps, focus return, Escape, typeahead and roving focus, which are easy to get subtly wrong by hand.

Three integration rules came out of testing:

1. A dialog opened from a menu item must stop the menu returning focus to its button, and must return focus to that button itself when it closes.
2. Dialog close buttons go last in the DOM, and a `data-autofocus` field wins over Radix's "first focusable element".
3. On touch, Radix decides whether a tap was outside the drawer at the `click`, not at `pointerdown`. A toast's Undo button must still be in the page then, so toasts are dismissed on the next tick.

**Keyboard shortcuts** match a pure function (`matchShortcut`) that is unit-tested. `⌘K` or `Ctrl+K` starts a new chat, as the Sidebar mockup shows. `Esc` stops, `Shift+Esc` focuses the message box, `Alt+↑/↓` moves between chats, and `/` searches and `?` shows help, both only when focus is outside a text field. Shortcuts are ignored while a dialog or menu is open. Values that change with navigation are read when the key is pressed, not from the last render.

## Consequences

- Milestones 3 and 4 have a finished contract and a ready test suite for the Spring Boot implementation. The mock's search is a stand-in for Postgres full-text search: it matches substrings, has no stemming, and orders by recency rather than rank.
- Switching branch is a server write, so the choice survives a refresh and is the same in every tab. The cost is one request per click on a version arrow.
- The main bundle grew from 183 kB to 229 kB gzipped, mostly Radix.
- Toasts are rendered beside, not inside, modal layers. Radix hides content outside the open modal from assistive technology, so a toast that appears while the phone drawer is open may not be announced.

## Revisit if

- Search needs ranking or stemming in the UI before Milestone 3. Then add `rank` to `ConversationSearchHit`.
- Branch switching feels slow on a real server. Then update the thread optimistically from the sibling ids and reconcile with the response.
- The bundle budget matters. Then lazy-load the dialogs, or replace the menu primitive.
