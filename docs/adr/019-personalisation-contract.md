# ADR 019: Settings, memory and assistants in the contract

**Status:** accepted · 2026-12-15

## Context

Milestone F4 builds the last mockup screens: Settings, Memory and the assistant picker. The server side arrives in Milestones 4, 10, 11 and 12. The rules about what may be remembered have to be in the contract, because a privacy rule that lives only in the UI isn't a rule.

## Decision

| Endpoint or schema | Behaviour |
|---|---|
| `GET, PATCH /settings` | Custom instructions, default model, `memoryEnabled`. |
| `/memories`, `/memories/{id}` | List, add, correct, pause, resume, delete one, delete all. `409` for a duplicate. |
| `/assistants`, `/assistants/{id}` | Built-in and own. Built-in ones answer `403` to changes. |
| `assistantId` on `PATCH /conversations/{id}` and on `Generation` | Change who answers next; record who answered. |
| `PATCH /auth/me`, `GET /usage`, `GET /account/export`, `DELETE /account` | The other sections of the Settings mockup. Deleting needs the password. |

**`PATCH /settings`, not the plan's `PUT`.** Each control saves on its own. With `PUT`, a switch flipped in one tab would overwrite instructions saved in another.

**A suggestion is a memory with status `candidate`.** Accepting sets `active`, and dismissing deletes the row. A candidate is never used in a prompt, and nothing can become a candidate again.

**The global switch stops use and creation.** When it is off, no memory enters a prompt and none is saved or suggested from a chat. Existing memories are kept, and can still be managed by hand. Temporary chats never create memories, whatever the switch says.

**The general assistant is the absence of one.** `assistantId: null` means general. There is no row to protect from editing, and deleting an assistant only has to clear a reference.

**The model is chosen in a fixed order:** picked for this chat, then the assistant's, then the user's default, then the server's. Changing the assistant of an open chat leaves its model alone.

**Tool policy is an allowlist, enforced by the server.** A tool that isn't listed is never offered to the model.

## Consequences

- Milestones 4, 10, 11 and 12 have contract tests to implement against.
- Usage and account data were planned for Milestone 12. Their UI and contract are here because the Settings mockup shows them; the server work stays in 12.
- A dismissed suggestion leaves no trace, so the same one can be suggested again.
- A memory outlives the chat it came from, without its source. Deleting a chat doesn't delete what was learned from it.
- Form limits exist in both Zod and `openapi.yaml`. A test fails when they differ.

## Revisit if

- Dismissed suggestions keep coming back. Then store a `dismissed` status.
- Memories need categories or expiry dates, which the plan's table has and the contract leaves out.
