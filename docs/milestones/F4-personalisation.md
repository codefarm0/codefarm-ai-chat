# Remember Me, But Ask First: Settings, Memory and Assistants

*Milestone F4 of Codefarm AI: forms that don't lose your work, memories you control, and assistants that change how the app teaches.*

**Status:** done · 2026-12-15 · [Milestone tracker](../MILESTONES.md) · [ADR 019](../adr/019-personalisation-contract.md)

---

## Introduction

After [F3](F3-knowledge-and-tools.md) the app could explain its answers, but it treated everyone the same. F4 makes it personal:

- **Settings** with five sections: Profile, Personalisation, Models, Usage, Data and export.
- **Memory** you can search, add, correct, pause and delete, with suggestions you accept or dismiss, and one switch that turns it all off.
- **Assistants**: General, Tutor, Interview Coach, and your own.

Personalisation is also where an app most easily becomes creepy, so the rules came before the screens. It's still browser code against the mock. The server side is Milestones 4, 10, 11 and 12.

---

## The big picture

```mermaid
flowchart LR
    subgraph You["What you set"]
        direction TB
        CI["Custom instructions"]
        AS["Assistant<br/>instructions, model, tools"]
        ME["Memories"]
        SW{"Memory on?"}
    end
    subgraph Build["Context for one answer"]
        direction TB
        L1["custom_instructions layer"]
        L2["memories layer<br/>relevant ones only"]
        TP["tools offered"]
    end
    UH["Under the hood"]

    CI --> L1
    AS --> L1
    AS --> TP
    ME --> SW
    SW -- yes --> L2
    SW -- no --> Z["0 memories"]
    L1 --> UH
    L2 --> UH
    Z --> UH

    classDef input fill:#DBEAFE,stroke:#2563EB,color:#1E3A8A
    classDef gate fill:#FEF3C7,stroke:#D97706,color:#78350F
    classDef layer fill:#EDE9FE,stroke:#7C3AED,color:#4C1D95
    classDef out fill:#DCFCE7,stroke:#16A34A,color:#14532D
    class CI,AS,ME input
    class SW gate
    class L1,L2,TP,Z layer
    class UH out
```

The Under the hood panel from F3 pays off here. Turn memory off, ask the same question, and the Memories row changes from *1 relevant* to *none used*. The switch can be checked, not just trusted.

---

## Memory, under your control

```mermaid
stateDiagram-v2
    direction LR
    [*] --> Suggested: noticed in a chat
    [*] --> Active: added by hand, or "remember that…"
    Suggested --> Active: Save
    Suggested --> [*]: Dismiss
    Active --> Paused: Pause
    Paused --> Active: Resume
    Active --> [*]: Delete
    Paused --> [*]: Delete

    classDef ask fill:#FEF3C7,stroke:#D97706,color:#78350F
    classDef on fill:#DCFCE7,stroke:#16A34A,color:#14532D
    classDef off fill:#E5E7EB,stroke:#6B7280,color:#1F2937
    class Suggested ask
    class Active on
    class Paused off
```

| Rule | Where it's checked |
|---|---|
| A suggestion is never used until you accept it | Unit test |
| Only memories that fit the question are used | Unit and contract tests |
| Switch off: nothing used, saved or suggested | Contract and browser tests |
| Temporary chats never create memories | Contract test |
| Each memory says where it came from | Contract test |

Saying "Remember that I deploy on Fridays" saves at once, and the answer shows a *Saved to memory* card. With memory off, or in a temporary chat, the answer says why it can't.

---

## Forms with React Hook Form and Zod

Earlier forms used `useState` for each field. That gets noisy with five fields, errors, a busy state and "are there unsaved changes?". React Hook Form tracks those, and Zod describes what is valid.

Three decisions matter more than the libraries:

1. **The rules can't drift.** Limits exist in both Zod and `openapi.yaml`. A test checks that each form accepts the contract's maximum length and refuses one character more.
2. **Server errors stay in the form.** "You already have this memory" appears beside the text you typed, and the text is still there.
3. **Leaving asks first.** `useUnsavedGuard` covers links, the back button and closing the tab.

Not everything is a form. The memory switch and the default model save immediately. They change at once and go back if the server refuses, which a test checks by breaking the connection.

---

## Assistants

An assistant is instructions, an optional model and a list of allowed tools. Pick one as you start a chat, or change it at the top of an open one. Earlier answers keep the assistant that wrote them.

Built-in assistants are read-only, but **Duplicate** gives you an editable copy. Deleting one of yours keeps its chats, which continue with General.

The tool list is an **allowlist enforced by the server**. The Tutor may not search the web, so in the mock the web search scenario gives it a normal answer instead.

---

## What testing caught

- **A starter that did half its job.** Clicking *Mock interview* before the assistants had loaded filled in the text but silently skipped the coach. Only repeated runs showed it. The click now waits for the list.
- **A search icon on top of its placeholder,** because two Tailwind padding classes met and the wrong one won. Only a screenshot showed it.
- **A squeezed chat title** once the header held an assistant and a model. The header now uses a container query, so the labels shorten when the side panel is open.

---

## The mockup walkthrough

The phase ends by comparing the mockups with the running app. All nine screens exist and work. These details don't, yet:

| In the mockup | In the app |
|---|---|
| Web and My documents toggles in the message box | Not built. They need the tool registry (Milestone 8) |
| Project picker on the welcome screen | Start the chat from the project page, or move it later |
| Collapse sidebar button | Not built |
| "2 sources" beside the token count | In Under the hood, under Sources |
| Small progress bar in the context button | Numbers only; the bar is in the panel |

---

## How to run and test

You need Node 22+ and pnpm 10 (`corepack enable`).

```bash
pnpm install             # new: react-hook-form, zod, @hookform/resolvers
pnpm dev                 # http://localhost:5173, mock API on
```

1. **Memory.** Account menu → *Settings and memory* → *Personalisation*. Save the suggestion, then pause a memory.
2. **The switch.** Ask *How should I structure a Spring service?* and open the layers button under the answer. Turn memory off and ask again.
3. **Remember.** Send *Remember that I deploy on Fridays*.
4. **A suggestion.** Send *I prefer constructor injection. Show me an example.* and go back to the memory page.
5. **Assistants.** Pick *Tutor* and ask anything. Then duplicate it and change the copy.
6. **Unsaved changes.** Edit your custom instructions and click another section.
7. **Delete account.** The mock accepts any password except `wrong`.

```bash
pnpm check               # types, 160 unit + contract tests
pnpm e2e                 # 138 runs on desktop and Pixel 7, plus 4 skipped by design
pnpm build
```

The browser suite ran three times in a row (414 runs) with no failures.

### Where things live

```text
codefarm-ai-frontend/src/features/settings/    SettingsPage and its five sections
codefarm-ai-frontend/src/features/assistants/  AssistantsPage, AssistantEditorPage, pickers
codefarm-ai-frontend/src/lib/schemas.ts        Zod rules, checked against openapi.yaml
codefarm-ai-frontend/src/components/           Field, useUnsavedGuard, ui/switch
codefarm-ai-frontend/src/mocks/memory.ts       relevance, "remember that…", suggestions
docs/adr/019-…                                 the decisions above
```

---

## Known limits

- **Relevance is word matching.** "Spring" finds a Spring memory, but a synonym doesn't. Embeddings arrive in Milestone 10.
- **Memories don't change the mock's answers.** They only appear in the context layers. The same is true of custom instructions and your own assistants' instructions.
- **Suggestions come from four phrases:** "I prefer", "I use", "I work" and "I'm learning".
- **Nothing stops you saving a secret.** The form advises against it. Server checks are Milestone 10.
- **A dismissed suggestion can come back.**
- **Email and password can't be changed.**
- **Deleting the account in the mock restores the sample data** at the next sign-in.
- **Sign-in and registration still use their F2 forms,** now with the shared `Field`.
- **Saved mock data was reset,** because its format changed.
- **The bundle is 973 kB (295 kB gzipped),** up from 808 kB (247 kB). Settings and assistants could be loaded on demand.

---

## Interview takeaways

### Concepts to know

- **Explicit and extracted memory:** what the user said to keep, and what the system proposes.
- **Provenance:** every memory says where it came from.
- **Optimistic update with rollback:** change the screen first, restore it on failure.
- **Dirty state:** knowing what is unsaved, and guarding every way out.
- **Allowlist:** an assistant gets only the tools it names.
- **`PATCH` or `PUT`:** partial updates are safer when controls save separately.

### Questions you might be asked

| Question | Short answer |
|---|---|
| How would you add memory to a chat app? | Store short facts with a source and status, let the user approve them, retrieve only the relevant ones, and offer one off switch. |
| Why not put every memory in the prompt? | It costs tokens, and unrelated facts make answers worse. |
| How do you prove the off switch works? | The manifest records how many memories were used. The test asks the same question before and after. |
| Client or server validation? | Both. The client for quick feedback, the server for safety, and a test that they agree. |
| When is an optimistic update wrong? | When it can't be undone. Deleting an account waits for the server. |
| What happens to chats when an assistant is deleted? | They stay and use the general one. The reference is cleared, not cascaded. |

### Talking points

- "The memory switch is checked by reading what went into the prompt, not by checking the switch."
- "The general assistant is `null`, so there's nothing to protect or migrate."
- "Running the suite three times found a race that one run had passed."

---

## Conclusion

F4 completes the frontend. Every mockup screen runs in the browser, and every endpoint it calls has a contract test that the real server must also pass.

**Next: Milestone 0, Foundation.** Docker Compose and a Spring Boot skeleton, and the first real answers to the contract.
