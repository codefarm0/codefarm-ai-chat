# Ask Again, Differently: Branches, Models and Instructions

*Milestone 4 of Codefarm AI: edit a question without losing the old one, choose who answers, and tell every model how you like it.*

**Status:** done · 2026-12-16 · [Milestone tracker](../MILESTONES.md) · ADRs [009](../adr/009-message-tree.md), [017](../adr/017-chat-experience-contract-and-ui-primitives.md), [023](../adr/023-user-settings-and-custom-instructions.md)

---

## Introduction

A chat is rarely a straight line. You ask, see that you asked badly, and ask again. After [Milestone 3](M3-everyday-chat.md) the server could keep several answers to a question, but not several questions, and there was no way back to an earlier version.

Now there is. You can also change a chat's model, set a default one, write instructions for every chat, rate answers, and trust that temporary chats really go away.

Most of this needed no new design. The screens were finished in F2 and F4, the contract with them, and messages have been a tree since Milestone 1.

---

## An edit is a new branch

```mermaid
flowchart TD
    Q1["One"] --> A1["Answer"] --> Q2["Two"] --> A2["Answer"]
    Q1b["One, but better"] --> A1b["New answer"]
    ROOT(("start")) --> Q1
    ROOT --> Q1b
    LEAF["active leaf"] -.-> A1b

    classDef old fill:#F3F4F6,stroke:#6B7280,color:#1F2937
    classDef new fill:#DCFCE7,stroke:#16A34A,color:#14532D
    classDef mark fill:#DBEAFE,stroke:#2563EB,color:#1E3A8A
    class Q1,A1,Q2,A2 old
    class Q1b,A1b new
    class LEAF,ROOT mark
```

Nothing is overwritten. The new question gets the same parent as the old one, and the chat's active leaf moves to the new answer. The model sees only the branch that leads there.

Going back raises a question: you click on "One", but where should the chat end? It follows the **newest** child at each step, down to the end of the branch. Otherwise "Two" would seem lost.

```sql
WITH RECURSIVE branch AS (
    SELECT id, 0 AS distance FROM messages WHERE id = :id AND conversation_id = :chat
    UNION ALL
    SELECT newest.id, distance + 1 FROM branch
    CROSS JOIN LATERAL (SELECT child.id FROM messages child
                        WHERE child.parent_message_id = branch.id
                        ORDER BY child.created_at DESC LIMIT 1) newest)
```

Three small rules:

- **The choice is stored**, so it survives a refresh and is the same in every tab.
- **Looking isn't activity.** Switching versions doesn't move the chat to the top of the list.
- **No switching while an answer is being written.** The server refuses it, not only the button.

---

## Who answers

| Where | Which model |
|---|---|
| A message or a regenerate that names one | that one |
| A chat | its own model, which you can change at any time |
| A new chat | your default, or else the server's |

Every version keeps the name of the model that wrote it, so you can compare two on the same question.

---

## Instructions that reach every model

```mermaid
flowchart LR
    S["Settings"] --> P["system message"]
    H["newest messages<br/>that still fit"] --> M["Ollama"]
    P --> M
    M --> A["answer"]
    P -. "not saved in the chat" .-> X["messages"]

    classDef set fill:#FEF3C7,stroke:#D97706,color:#78350F
    classDef run fill:#DBEAFE,stroke:#2563EB,color:#1E3A8A
    classDef out fill:#DCFCE7,stroke:#16A34A,color:#14532D
    class S,P set
    class H,M run
    class A,X out
```

They take room in the context window, so their tokens are counted before the history is cut. Without that, Ollama would silently drop the beginning of the prompt: the instructions themselves.

We tried all four models with "I am a Java developer. Answer in at most two sentences. End every answer with the word BANANA." All of them said BANANA. Asked "What is my job?", though, Qwen replied "Your job is to act as a Java developer". The prompt now says that "I" means the user. In a later comparison both wordings did equally well, so this is clearer rather than proven better.

---

## Temporary means temporary

A temporary chat is deleted 24 hours after its last message. The server looks every ten minutes, and right after it starts, because a laptop isn't always on.

It is one `DELETE` statement. If a message arrives at the same moment, Postgres waits for it, checks the time again, and keeps the chat.

---

## How to run and test

```bash
pnpm infra:up
pnpm api:dev             # restart it: adds the new tables by itself
pnpm dev:hybrid          # second terminal: http://localhost:5173
```

Try this:

1. Ask two questions. Click the pencil below the first one, change it and send.
2. Use the arrows to go back. The second question is there again. Refresh the page.
3. Choose another model at the top, then **Regenerate**, and compare the two versions.
4. **Settings → Personalisation:** write an instruction, then ask something.
5. **Settings → Models:** choose a default and start a new chat.

```bash
pnpm api:test            # 129 backend tests; no Ollama needed
pnpm check               # 174 web unit + contract tests
pnpm e2e                 # 140 browser runs on the mock, plus 4 skipped by design
pnpm e2e:real            # 42 browser runs on Spring Boot with a stand-in for Ollama
```

### Where things live

```text
codefarm-ai-backend/src/main/java/in/codefarm/ai/
  settings/UserPreferences                         what other features may ask
  assistant/service/AnswerService                  send, edit, regenerate
  assistant/service/SystemPrompt                   wording of the instructions
  conversation/repository/MessageRepository        findEndOfBranch
  conversation/service/FeedbackService
  conversation/service/TemporaryChatCleanup
```

---

## Known limits

- **Memory is still mocked** in `pnpm dev:hybrid`. Its switch is saved on the server but has no effect until Milestone 10.
- **Usage, data export and deleting the account are mocked too** (Milestone 12). "Delete account" doesn't delete your real account yet.
- **Ratings are only stored.** They become test data for the evaluations in Milestone 7.
- **Old versions can't be deleted** one by one, only with the whole chat.
- **An expired temporary chat** can stay for up to ten minutes longer.

---

## Interview takeaways

### Concepts to know

- **Adjacency list:** each row knows its parent. Simple to write, and read with a recursive query.
- **`LATERAL`:** a subquery that runs once for each row and can use its values.
- **Idempotency key:** a repeated edit returns the first result instead of a third version.
- **Absent is not null:** in a PATCH, "not sent" keeps the value and `null` clears it.
- **Context budget:** everything in the prompt competes for the same window.

### Questions you might be asked

| Question | Short answer |
|---|---|
| Why a tree and not version numbers? | An edit in the middle changes everything after it. A tree keeps both futures without copying. |
| Why store the active branch on the server? | It survives a refresh and is the same on every device. |
| How do you prevent two updates of the settings from overwriting each other? | Each request changes only its own columns, in one statement. |
| Why is the system prompt not saved as a message? | It belongs to the user, not to the chat, and must not show up in search or export. |
| How do you delete expired rows safely while users write? | One statement with the condition in it. Postgres checks it again after waiting for a lock. |

### Talking points

- "The expensive decision was the message tree in Milestone 1. Branching was then a matter of endpoints."
- "We broke eight rules on purpose. The tests caught seven. The eighth, saving one user's settings into everybody's, got a test the same day."
- "Screenshots still find what tests don't: two buttons on a phone that had slipped onto different lines."

---

## Conclusion

Exploring is now free: nothing you ask is lost, and nothing is final.

**Next: Milestone 5, Context engine.** Long chats that stay useful when they no longer fit, and a look at exactly what the model was given.
