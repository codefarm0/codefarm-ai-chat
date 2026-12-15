# Conversations as Trees: Building the Chat Experience

*Milestone F2 of Codefarm AI: search, rename, archive, delete and export; edit and regenerate with version switchers; the model picker, feedback and temporary chats; sign-in; and a keyboard and phone pass that found six real bugs.*

**Status:** done · 2026-12-13 · [Milestone tracker](../MILESTONES.md) · [ADR 017](../adr/017-chat-experience-contract-and-ui-primitives.md)

---

## Introduction

After [F1](F1-chat-core.md) you could hold one conversation well: answers streamed smoothly, survived a refresh, and every failure had a visible state. But you couldn't *manage* conversations. There was no search, no rename, no way to see the older answer that Retry left behind, and the model chip was a label.

F2 delivers everything a user does with conversations:

- a **sidebar** with search, and a menu on every chat: rename, archive, export as Markdown or JSON, delete,
- an **archived chats** page, with Undo and Restore,
- **edit** a message and **regenerate** an answer, each creating a new version, with **‹ 2 / 3 ›** switchers that survive a refresh,
- a **model picker** for the next answers, a **reasoning panel**, **thumbs feedback** and **temporary chats**,
- **sign-in and registration** screens, and sign-out,
- **keyboard shortcuts** and a **phone layout** with a proper modal drawer.

It's still all browser code against the mock. The server side of these features is Milestones 3 and 4, and their contract is now written and tested.

---

## The big picture

```mermaid
flowchart LR
    subgraph Screens["Screens"]
        direction TB
        Auth["Sign in / Register"]
        Side["Sidebar<br/>search, chat menus, account"]
        Chat["ChatPage<br/>picker, versions, edit, feedback"]
        Arch["Archived chats"]
    end
    subgraph Hooks["Actions"]
        direction TB
        CA["useChatActions<br/>send, edit, retry, switchVersion, rate"]
        CV["useConversationActions<br/>rename, archive, delete, export, setModel"]
        KB["useGlobalShortcuts<br/>matchShortcut()"]
    end
    subgraph Prim["Radix primitives"]
        direction TB
        DM["DropdownMenu"]
        DL["Dialog / Drawer"]
    end
    Contract[("openapi.yaml<br/>+ 5 endpoints")]
    Mock["MSW mock<br/>search, export, branches"]

    Side --> CV
    Chat --> CA
    Chat --> CV
    Arch --> CV
    Side --> DM
    Chat --> DM
    Side --> DL
    CA --> Mock
    CV --> Mock
    Contract -. types .-> CA
    Contract -. types .-> CV
    Contract -. contract tests .-> Mock

    classDef screen fill:#DBEAFE,stroke:#2563EB,color:#1E3A8A
    classDef hook fill:#EDE9FE,stroke:#7C3AED,color:#4C1D95
    classDef prim fill:#DCFCE7,stroke:#16A34A,color:#14532D
    classDef data fill:#FEF3C7,stroke:#D97706,color:#78350F
    class Auth,Side,Chat,Arch screen
    class CA,CV,KB hook
    class DM,DL prim
    class Contract,Mock data
```

Every action follows one of two cache patterns:

- **Write, then set:** rename, archive and model changes return the updated conversation. It goes straight into the cache, and the lists are invalidated.
- **Write, then follow:** edit and regenerate start a generation. The client subscribes to its stream at once, and refetches the thread when the stream ends, exactly as in F1.

---

## Step 1: Contract first, again

The plan schedules search and export for Milestone 3, and branch switching, edit and feedback for Milestone 4. F2 needs them now, so they went into `openapi.yaml` before any UI code:

| Endpoint | What it does |
|---|---|
| `GET /conversations/search?q=` | Title and message search across every branch, with a snippet |
| `GET /conversations/{id}/export?format=` | Markdown or JSON of the active thread |
| `PUT /conversations/{id}/active-leaf` | Switch branch, stored on the server |
| `POST /messages/{id}/edit` | New user version, new answer |
| `PUT /messages/{id}/feedback` | Thumbs up, down, or cleared |

`PATCH /conversations/{id}` also gained `defaultModelId`. The temporary-chat rule (out of the list and search, deleted 24 hours after the last activity) is now written into the `Conversation` schema, so the backend has a definition to implement rather than a guess.

Then `pnpm gen:api`, then the mock, then **16 new contract tests**. Every new response is validated against the spec, and so is every refusal: `400` for an answer you try to edit, `409` for a branch switch mid-answer, `413` for an edit that's too large, and `401` everywhere once signed out. These are the tests the Spring Boot server must pass in Milestones 3 and 4.

---

## Step 2: Conversations are trees

The data model has been a tree since F0: each message has a parent, and siblings share one. F2 is the first milestone that lets you *walk* it.

```mermaid
flowchart TB
    Q1["You: How do I avoid<br/>rebalance pauses?"]
    A1["Answer v1<br/>deepseek-r1"]
    A2["Answer v2<br/>deepseek-r1"]
    A3["Answer v3<br/>mistral (Regenerate)"]
    Q2["You: Show static membership"]
    A4["Answer"]

    Q1 --> A1
    Q1 --> A2
    Q1 --> A3
    A2 --> Q2 --> A4

    classDef user fill:#DBEAFE,stroke:#2563EB,color:#1E3A8A
    classDef ans fill:#F3F4F6,stroke:#9CA3AF,color:#374151
    classDef active fill:#DCFCE7,stroke:#16A34A,color:#14532D
    class Q1,Q2 user
    class A1,A3 ans
    class A2,A4 active
```

The **active leaf** decides which path you see: root to leaf, by a recursive walk. Three operations change it:

| Action | New node | Active leaf becomes |
|---|---|---|
| Regenerate | Assistant sibling of the answer | The new answer |
| Edit | User sibling of the message, plus its answer | The new answer |
| Switch version | None | The **deepest** descendant of the chosen sibling, following the newest child at each level |

The third rule matters. Switching from answer v3 back to v2 must show v2's follow-up conversation too, not v2 on its own. The contract test for this edits a question, then switches back to the original question, and checks that the active leaf is the original answer.

The switch is a **server write**, not client state. That costs a request per arrow click, but the choice survives a refresh and is the same in every tab. The e2e test switches, reloads, and checks it's still on `1 / 2`.

While an answer is generating, every version control in the chat is disabled. The server refuses with `409` anyway, but the UI shouldn't offer an action that will fail.

### Regenerate with a different model

The model picker sets the conversation's model for the **next** answers. Regenerate sends that model explicitly, so "pick Mistral, then Regenerate" adds a Mistral version beside the Llama one, and each answer's footer names its model. The Playwright test does exactly that, then switches back and sees `llama3.1-8b` again.

---

## Step 3: Menus, dialogs and focus

F2 brought the first menus and dialogs into the app. Instead of hand-rolling focus management, the app uses **Radix** primitives, styled with the design tokens in the shadcn/ui pattern from F0. Radix gives focus traps, focus return, Escape, typeahead and arrow-key navigation.

It still took three fixes to get right, and each was found by a keyboard or phone test:

```mermaid
sequenceDiagram
    autonumber
    participant U as Keyboard user
    participant T as ⋯ button
    participant M as Menu
    participant D as Rename dialog

    U->>T: Enter
    T->>M: open, focus "Rename"
    U->>M: Enter on Rename
    rect rgb(254, 226, 226)
        Note over M,T: Before: the menu closes and pulls focus back to ⋯,<br/>and the dialog focuses its X button.
    end
    rect rgb(220, 252, 231)
        M->>D: open. The menu skips its focus return
        D->>D: focus [data-autofocus], the Name field
        U->>D: type, Enter
        D->>T: on close, focus ⋯ explicitly
    end
```

1. **Dialog from a menu.** The menu's own focus return fought with the dialog's. The fix: the menu skips its focus return while a dialog is opening, and the dialog returns focus to the menu button itself when it closes. After a delete the row is gone, so focus goes to the message box.
2. **The first focusable element isn't always the right one.** The dialog's X button came first in the DOM, so it got focus. Close now comes *last* in the DOM (still drawn top-right), and a field marked `data-autofocus` wins.
3. **Touch decides "outside" at the click.** On a phone, tapping **Undo** in a toast closed the sidebar drawer. Radix waits for the `click` on touch devices before deciding a tap was outside. By then Undo had removed the toast, so the tapped button was no longer in the page and the drawer's "ignore toasts" check failed. Toasts are now removed on the next tick.

The phone drawer is now a real modal dialog: focus is trapped inside it, and closing it returns focus to the menu button. A tap doesn't focus that button, so focus is returned to it explicitly. In the drawer, the first Escape in the search field clears the search, and only the second closes the drawer.

---

## Step 4: Keyboard first

The plan's acceptance criterion is "keyboard-only use works for send, stop, new chat and navigation". The shortcuts are a pure function, `matchShortcut(event, context)`, unit-tested for both macOS and other platforms:

| Keys | Action | Works while typing? |
|---|---|---|
| `Enter` / `Shift+Enter` | Send / new line | Yes |
| `Esc` | Stop generating | Yes |
| `⌘K` / `Ctrl+K` | New chat (as in the Sidebar mockup) | Yes |
| `Shift+Esc` | Focus the message box | Yes |
| `Alt+↑` / `Alt+↓` | Previous / next chat | Not in a field with text, where they move the caret |
| `/` | Search chats | No, it would type a slash |
| `?` | Show all shortcuts | No |

Shortcuts are ignored while a dialog or menu is open, so Escape closes the menu rather than stopping an answer. Buttons carry `aria-keyshortcuts`.

A stale-closure bug turned up here. `Alt+↓` then `Alt+↑` should return to the same chat, but the second press did nothing. The key listener read the current chat id from the last render, and the second press arrived before React had re-rendered after the first navigation. The handler now reads the route and the cached list **when the key is pressed**. It's the same lesson as F1's race, from the other side: **values that a previous event changed must be read at event time.**

The Playwright journey uses no mouse at all. It opens a chat, presses `⌘K`, types, sends with `Enter`, stops with `Esc`, moves between chats, searches with `/` and opens help with `?`. A second journey renames a chat through the menu and checks where focus lands at each step.

---

## Step 5: The rest of the scope

**Search.** The input is debounced at 250 ms and starts at 2 characters. It keeps the previous results while typing, so the list doesn't flicker. Matches are wrapped in `<mark>`, by a small `highlight()` function with its own tests (it escapes regex characters, so searching `group.instance.id` works). A screen-reader live region announces "3 chats found" once results settle, not on every keystroke. Archived chats are found too, and labelled as archived.

**Archive and delete.** Archive shows a toast with **Undo**. Archived chats have their own page with Restore. Delete always asks first, and says that every version of every message goes with the chat.

**Export.** Markdown has headings for each speaker, the model per answer, and sources, but no reasoning. JSON keeps the full message objects. The server names the file, for example `kafka-consumer-rebalancing.md`.

**Reasoning panel.** It's a proper disclosure (`aria-expanded`). It is open while the model is thinking, so the wait shows progress, and closes once the answer starts, unless you've toggled it yourself. A line inside says reasoning is never sent back to the model, which is the plan's rule.

**Feedback.** Thumbs up and down are toggle buttons (`aria-pressed`). Choosing the same thumb again clears it. The change shows at once and is reverted if the server refuses.

**Temporary chat.** A toggle on the welcome screen. The welcome text changes to explain the rule, the chat shows a banner, and it never appears in the sidebar or search. The next New chat starts as a normal one again.

**Sign-in.** The screens follow the mockup. The browser checks fields first (valid email, a 12-character password), then the server's problem details are shown as they come. A signed-out visit to `/archived` goes to `/login?next=%2Farchived` and back after signing in, and `next` only accepts paths inside the app. A session that expires mid-use shows up as a `401` on any query, which re-checks who is signed in and redirects. Signing out clears cached data, live streams and drafts.

---

## How to run and test

You need Node 22+ and pnpm 10 (`corepack enable`).

```bash
pnpm install
pnpm dev                 # http://localhost:5173, mock API on
```

A short tour:

1. **Versions.** Open *Kafka consumer rebalancing* and press **‹** under the answer: version 1 of 2. Refresh, and it's still version 1.
2. **Regenerate with another model.** Open *Spring AI tool-calling loop*, pick **Mistral 7B** in the model picker, then press Regenerate. Version 2 names `mistral`.
3. **Edit.** Press the pencil under a question, change it, and press Enter. The question gets its own **‹ 2 / 2 ›**.
4. **Manage.** Use a chat's **⋯** menu to rename, archive (then Undo), export, or delete it. Find archived chats in the account menu under **Archived chats**.
5. **Search.** Type `group.instance.id` in the sidebar.
6. **Temporary chat.** Toggle it on the welcome screen and send. The chat isn't in the sidebar.
7. **Keyboard.** Press `?` for every shortcut. Try `⌘K`, `Esc` mid-answer, and `Alt+↓`.
8. **Sign out** from the account menu. Any password except `wrong` signs you in. On Register, `taken@codefarm.local` is already taken.
9. **Phone.** Use the browser's device mode. The model sits under the title, and the sidebar is a drawer.

Tests:

```bash
pnpm check               # types, 87 unit + contract tests
pnpm e2e                 # 31 journeys × desktop and Pixel 7 = 59 runs (3 skipped by design)
pnpm build               # production build
```

| Layer | New in F2 |
|---|---|
| Unit | Shortcut matching (macOS and others, typing, IME), next and previous chat, search highlighting, mock search and snippets, export Markdown and file names, the temporary-chat purge |
| Contract | Archive, list archived, restore, model change, validation; search (any branch, every word, title-only, temporary excluded, too short); export (both formats, 404); switching branch (persists, deepest leaf, 409, 400); edit (new version, 400, 409, idempotent); regenerate with a model; feedback; register; 401 everywhere once signed out |
| End to end | Rename, archive and Undo and Restore, delete and cancel, export downloads, search and no results, switch version and refresh, regenerate with another model, edit, edit too large, versions locked while generating, feedback after reload, reasoning panel, temporary chat, welcome-screen model, sign out and in, `next` redirect, registration errors, keyboard-only journey, keyboard menus and dialogs, phone drawer focus |

The suite ran three times in a row (177 runs) with no failures.

### Where things live

```text
codefarm-ai-frontend/src/components/ui/           dropdown-menu, dialog (+ phone drawer), button
codefarm-ai-frontend/src/components/Toaster       notices with Undo, portalled beside modal layers
codefarm-ai-frontend/src/features/auth/           sign-in and registration screens, useSignOut
codefarm-ai-frontend/src/features/conversations/  ConversationMenu, rename and delete dialogs, ArchivedPage, actions
codefarm-ai-frontend/src/features/chat/           ModelPicker, VersionSwitcher, UserMessage (edit), AssistantMessage
codefarm-ai-frontend/src/features/layout/         Sidebar, SidebarSearch, highlight, AppLayout (auth guard, drawer)
codefarm-ai-frontend/src/features/shortcuts/      matchShortcut, useGlobalShortcuts, ShortcutsDialog
codefarm-ai-frontend/src/mocks/                   search.ts, export.ts, purgeExpiredTemporary in db.ts
docs/adr/017-…                                    the decisions above
```

---

## Known limits

- **The mock's search isn't full-text search.** It matches substrings with no stemming or ranking, and orders by recency. Postgres full-text search arrives with Milestone 3.
- **No pagination in the sidebar.** It loads the first 30 chats. Pagination is part of Milestone 3's scope.
- **A search result opens the chat on its current branch,** not necessarily the branch with the matched message, even though the hit includes `messageId`.
- **Toasts may not be announced while the phone drawer is open.** Radix hides content outside the open modal from assistive technology.
- **Phone shortcuts are not tested.** Phones have no hardware keyboard, so the keyboard journeys run on desktop only.
- **Temporary chats are purged by the mock on load, list and search.** The server will need a scheduled job.
- **The bundle grew to 735 kB (229 kB gzipped)** from 596 kB (183 kB), mostly Radix. Lazy-loading dialogs is an option if it matters.
- **Settings, memory, assistants, projects and documents are still absent.** They are F3 and F4.
- **Still no ESLint.**

---

## Interview takeaways

### Concepts to know

- **Conversations as trees:** messages with parents, siblings as versions, and an *active leaf* that selects the path to show. Edit and regenerate add siblings. Nothing is overwritten.
- **Branch switching lands on the deepest leaf,** following the newest child, so switching back to an old version restores its whole follow-up conversation.
- **Server-stored UI state** (the active branch) vs. client-only state (the open menu): store it on the server when it must survive a refresh or be the same across tabs.
- **Optimistic updates with rollback:** apply the change to the cache, send the request, and restore the previous value on failure.
- **Focus management:** where focus goes when a menu opens a dialog, when the dialog closes, and when the thing that had focus is deleted.
- **Stale closures:** event handlers registered by effects capture old render values. Read changing values at event time, from refs, the router or the cache.
- **Debounce plus keep-previous-data** gives smooth, flicker-free search as you type.

### Questions you might be asked

| Question | Short answer |
|---|---|
| How would you model "edit a message" without losing history? | Insert the edit as a sibling of the original, with its own answer, and move the active leaf. The original subtree stays reachable through a version switcher. |
| What happens to later messages when you switch to an earlier version? | You see that version's own descendants. The server walks to its deepest leaf, newest child first. Other branches are untouched. |
| Why is the selected branch stored on the server? | So it survives a refresh, is the same in every tab, and the context builder can use the same active path. |
| How do you test keyboard accessibility? | A Playwright journey with no mouse: shortcuts, Enter and Escape, menus with arrows and Enter, and checking which element has focus after each step. |
| Why use Radix instead of writing your own dropdown? | Focus traps, focus return, roving tabindex, typeahead and Escape are easy to get subtly wrong. Even with Radix, opening a dialog from a menu needed explicit focus handling. |
| How does sign-in redirect safely? | `?next=` accepts only paths starting with a single `/`, so it can't send the user to another origin (an open-redirect bug). |
| What's a temporary chat, exactly? | One that is left out of history and search, never creates memories, and is deleted 24 hours after its last activity. The rule is written into the API contract. |

### Talking points

- "Every F2 feature started as an OpenAPI change with contract tests, so Milestones 3 and 4 inherit a ready acceptance suite for the server."
- "The keyboard and phone tests found six real bugs that mouse tests on desktop never would: focus lost between a menu and a dialog, the wrong autofocus, a stale closure, a drawer closing on a toast tap, Escape closing the drawer instead of clearing search, and focus not returning after the drawer closed."
- "Branch switching walks to the deepest leaf, so 'go back to version 1' restores the conversation you had, not one orphaned message."

---

## Conclusion

F2 completes the conversation experience against the mock. The tree model from F0 finally shows: you can edit, regenerate and switch freely, and nothing is ever lost. The contract has grown to cover search, export, branching and feedback, each with tests the real server must pass.

The most useful lesson was again in testing beyond the happy path. Mouse tests on desktop passed early. Keyboard-only and phone runs found the bugs that matter to real users, all of them about focus and timing.

**Next: F3, Knowledge and tools UI.** Projects, document upload with live processing status, citations with previews, tool activity cards and approvals, and the Under the hood panel.
