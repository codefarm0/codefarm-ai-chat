# What the Model Gets to See: Budgets, Summaries and Honest Numbers

*Milestone 5 of Codefarm AI: chats that outgrow the model's window, and still remember your name.*

**Status:** done · 2026-12-17 · [Milestone tracker](../MILESTONES.md) · ADR [024](../adr/024-context-engine.md)

---

## Introduction

A model remembers nothing. Every answer starts with the whole chat being sent again, and a local model has room for only so much: 16K tokens, about 30 pages, for question and answer together.

Until now, the server simply dropped the oldest messages. The model then forgot your name, and nobody told you. Now old messages are replaced by a summary, the numbers are measured rather than guessed, and **Under the hood** shows exactly what went in.

---

## From chat to prompt

```mermaid
flowchart LR
    S["system prompt"] --> B["ContextBuilder"]
    C["your instructions"] --> B
    N["summary"] --> B
    R["recent messages"] --> B
    Q["your question"] --> B
    B --> P["prompt that fits"] --> M["Ollama"]
    B --> F["manifest:<br/>counts, no content"] --> U["Under the hood"]
    M -- "real token count" --> T["ratio per model"] --> B

    classDef input fill:#FEF3C7,stroke:#D97706,color:#78350F
    classDef run fill:#DBEAFE,stroke:#2563EB,color:#1E3A8A
    classDef out fill:#DCFCE7,stroke:#16A34A,color:#14532D
    class S,C,N,R,Q input
    class B,P,M,T run
    class F,U out
```

The rules are short:

1. If the whole chat fits, send the whole chat.
2. If not, use the summary that covers least and still makes it fit.
3. If your question alone is too big, refuse it with `CONTEXT_TOO_LARGE`. Never cut it.

The same chat always gives the same prompt, so all of this is tested without a model.

---

## Counting without a tokenizer

"Four characters per token" is the usual rule. We checked it against real counts from Qwen:

| Text | Real tokens compared with the rule |
|---|---:|
| English | 1.0 × |
| Java code | 0.8 × |
| Hindi | 3.6 × |
| Numbers | 4.0 × |

A budget built on that rule fails for a Hindi chat or a CSV file. So each kind of character has its own weight, and a ratio per model corrects what is left. The ratio is learned from every answer. It goes up quickly and down slowly, because the two mistakes aren't equally bad: too low loses part of your chat, too high only wastes some room.

---

## Summaries that know their branch

```mermaid
flowchart TD
    A["The port is 7443"] --> B["..."] --> S1["summary 1<br/>covers up to here"] --> C["recent messages"]
    A2["The port is 9000<br/>(edited)"] --> D["..."] --> S2["summary 2"]
    ROOT(("start")) --> A
    ROOT --> A2

    classDef old fill:#F3F4F6,stroke:#6B7280,color:#1F2937
    classDef new fill:#DCFCE7,stroke:#16A34A,color:#14532D
    classDef sum fill:#DBEAFE,stroke:#2563EB,color:#1E3A8A
    class A,B,C,ROOT old
    class A2,D new
    class S1,S2 sum
```

Each summary remembers the last message it covers. It counts only on branches that contain that message, so an edited question never meets facts from the version you abandoned.

A background job writes it when the chat is about half full, while you read. It gives way to any answer. If you are faster than the job, your answer waits for the summary.

---

## What real models taught us

All tests with a fake model passed. The first evaluation with a real one didn't:

- **A healthy answer was declared dead.** Reading a nearly full window took longer than our 2-minute limit for silence. It is 5 minutes now.
- **The summary retold pasted documents and dropped the deadline** that the user had mentioned in one sentence. Long messages are now shortened before they are summarized. That also cut a step from about two minutes to under 30 seconds.
- **The evaluation itself was too slow**, at more than ten minutes. It now gives the model a 6K window instead of 16K. All budgets are shares of the window, so the same code runs, in about two minutes.

The result with `qwen2.5:7b`: 20 of 24 messages existed only as a summary of about 500 tokens, and it answered **7 of 9** questions. It still lost a date and the wish for answers of at most three sentences. The [report](../../evals/reports/context-2026-12-16.md) has the details. It is a single run, so take it as a smoke test, not as a score.

---

## How to run and test

```bash
pnpm infra:up
pnpm api:dev             # restart it: adds the new tables by itself
pnpm dev:hybrid          # second terminal: http://localhost:5173
```

Try this:

1. Ask something, then open **Under the hood** below the answer. The layers add up to the estimate, and Ollama's own count is next to it.
2. Tell it your name, paste a few long texts, and ask for your name again. The row **Summary** shows how many messages it stands for.
3. Paste a whole book. The message is refused, and stays in the box.

```bash
pnpm api:test            # 150 backend tests; no Ollama needed
pnpm check               # 174 web unit + contract tests
pnpm e2e                 # 140 browser runs on the mock, plus 4 skipped by design
pnpm e2e:real            # 46 browser runs on Spring Boot with a stand-in for Ollama
pnpm eval:context        # real model, small window, about two minutes
```

### Where things live

```text
codefarm-ai-backend/src/main/java/in/codefarm/ai/context/
  ContextBuilder                 what other features may use
  service/ContextAssembler       the rules above, without any database
  service/TokenCounter           weights and ratio
  service/Summarizer, SummaryJob
codefarm-ai-backend/src/main/resources/prompts/    versioned prompt files
evals/context.mjs, evals/scenarios/context.json
```

---

## Known limits

- **Summaries forget.** Small models drop details, and the middle of a very long message is never summarized.
- **Waiting for a summary looks like waiting in line.** With several long messages in a row, that can take a minute or more.
- **Reading is slow.** After a new summary, the model has to read the whole prompt again.
- **The default budgets are estimates**, checked with one model. They are settings under `codefarm.context`.
- **Memories and documents aren't in the prompt yet** (Milestones 7 and 10).

---

## Interview takeaways

### Concepts to know

- **Context window:** prompt and answer share it.
- **Context engineering:** choosing what goes in, in which order, and what is left out.
- **Rolling summary:** each one continues the one before.
- **Calibration:** correcting an estimate with measured values.
- **Prefix cache:** a runtime can reuse the beginning of a prompt that hasn't changed.
- **Evaluation:** checking a model's behaviour with scenarios, because unit tests can't.

### Questions you might be asked

| Question | Short answer |
|---|---|
| What happens when a chat is longer than the window? | Old messages are replaced by a summary, and recent ones stay word for word. |
| How do you count tokens without the model's tokenizer? | Estimate by kind of character, correct with the model's own counts, keep a margin. |
| How do you notice a silent cut? | Compare the runtime's count with what we allowed. |
| Why does the ratio rise faster than it falls? | Too low an estimate loses text. Too high only wastes room. |
| How do summaries work with branches? | Each belongs to a message, and is valid only where that message is. |
| What if summarizing fails? | The answer still comes, without the oldest messages. Background work must not break chat. |

### Talking points

- "The fake model proved our logic. The real one found a timeout that killed healthy answers."
- "The biggest gain in quality came from giving the summarizer less to read."
- "We shrank the window, not the test. Ten minutes became two, and the code under test stayed the same."

---

## Conclusion

The model still remembers nothing. The server now decides what to remind it of, and shows you.

**Next: Milestone 6, Documents pipeline.** Files that can be uploaded, read and searched.
