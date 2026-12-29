# 003: Every answer in a project mentions the attached file

*Why a chat that can use files always gets passages from them, and why the Tutor talks about them most.*

**Area:** grounded answers, assistants · **Milestone:** 11 · **Date:** 2026-12-29 · Related: [001](001-search-always-finds-something.md), [ADR 025](../adr/025-grounded-answers-and-scopes.md), [ADR 028](../adr/028-assistants.md), [Milestone 8 known limits](../milestones/M8-controlled-tools.md)

---

## The question

> While chatting in projects, with Tutor, an assistant or a plain chat, it's always referring to the doc attached. Is that intentional or is something wrong?

## Short answer

Partly intentional. In a chat that can use files (its own, its project's, or the library), the server searches them for **every** message and adds the 8 nearest passages to the prompt (ADR 025). It never checks whether they are near *enough*: a search by meaning always finds something ([001](001-search-always-finds-something.md)).

The rest comes from our own prompt. The sources rules tell the model: *"If the passages don't contain the answer, say that the user's files don't cover it."* For a question that has nothing to do with the file, that is an instruction to mention the file.

The Tutor makes it worse. Its rule to *"find out what the learner already knows"* combines with a résumé in the prompt, so it asks about your experience from the file.

---

## What happens

```mermaid
flowchart LR
    Q[Any message] --> H{Chat can<br/>use files?}
    H -->|no| P[Prompt without passages]
    H -->|yes| S[Search: 8 nearest passages<br/>no relevance check]
    S --> D[documents block<br/>+ sources rules]
    D --> M[Model]
    M --> A[Cites the file, or says<br/>your files don't cover it]

    classDef ours fill:#DCFCE7,stroke:#16A34A,color:#14532D
    classDef gap fill:#FEE2E2,stroke:#DC2626,color:#7F1D1D
    classDef model fill:#FEF3C7,stroke:#D97706,color:#78350F
    class H,P,D ours
    class S gap
    class M,A model
```

The code is in `ContextService.withFiles`: `documents.hasReadyFiles(...)` decides, not the question.

## What we measured

qwen2.5:7b, temperature 0, the server's prompt files. The passages were three from a résumé, and the four questions had nothing to do with it: a binary search tree, HTTPS, recursion, "Thanks!". The same questions were asked without passages for comparison.

| Assistant | Mentions the file, with passages (as now) | Without passages |
|---|---:|---:|
| General | 1 of 4 | 0 of 4 |
| Tutor | **4 of 4** | 0 of 4 |
| Interview Coach | 1 of 4 | 0 of 4 |

What the model said:

- Tutor, "What is a binary search tree?" → *"The passages in your files don't cover binary search trees. Let's start…"*
- Tutor, "How does HTTPS work?" → *"Your resume mentions Java and Spring Boot… but it doesn't cover how HTTPS works."*
- Tutor, "Explain recursion" → *"Do you have any experience with recursion in your projects or education? [3]"*
- General, "Thanks!" → *"You're welcome! According to the resume, [name] has 9 years of experience…"*
- Coach, "Thanks!" → *"Great, [name]! Let's start with the first question…"*, using the name from the file (shown here as [name]).

Milestone 8's eval saw the same with the general assistant: the on-call rota added to "What time is it in Tokyo?".

## Ways to handle it

| Option | What it does | Cost |
|---|---|---|
| 1. Soften the sources rules | Say "the files don't cover it" only when the question is about the files. Otherwise ignore passages that don't help, silently | A new prompt version and an eval run. The model still sees the passages |
| 2. A relevance gate | Add passages only if one shares a meaningful word with the question, or the hybrid search ranks it by words as well as meaning | Questions phrased differently from the file lose their passages. [001](001-search-always-finds-something.md) showed a similarity threshold alone doesn't work |
| 3. Search as a tool | Don't add passages up front. Offer `document_search`, which exists since Milestone 8, and let the model call it | Small models miss tool calls, so answers about your files would get worse. One more round per answer |
| 4. A switch per chat | "Use files" on or off in the composer | The user has to think about it |
| 5. Per assistant | The assistant's tool policy also decides whether passages are added | The Tutor would lose your notes, which is when it's most useful |

Options 1 and 2 together are the likely fix: 2 removes most passages that don't belong, and 1 stops the model talking about the ones that remain. Each should be measured with the eval above before it is used.

## What we did

Nothing yet, at the user's request. This page records the measurement. The fix belongs in a milestone, with an eval scenario for unrelated questions in a chat with files.

---

## How to see it yourself

1. In a project with one file, ask something unrelated, then open **Under the hood** on the answer: the *Documents* layer shows passages were added.
2. Ask the same in a chat outside the project. No passages, no mention of the file.

## Talking points

- "Retrieval that runs on every message is a default, not a decision. Something has to decide whether the passages belong."
- "One line of prompt, 'say the files don't cover it', turned honesty into noise for every off-topic question."
- "Assistant prompts interact with retrieval: the Tutor's 'find out what the learner knows' made it mine the résumé."
- "The measurement took a minute and told us which of the two causes matters for which assistant."

## Concepts

- **Always-on retrieval vs on-demand retrieval:** passages added to every prompt, or fetched by a tool when the model decides.
- **Retrieval gating:** deciding *whether* to retrieve, separately from *what* to retrieve.
- **Prompt interaction:** rules from different layers (role, sources) combine in ways neither was written for, so they're evaluated together.
- **Context pollution:** irrelevant text in the prompt changes answers, even when the model is told to ignore it.
