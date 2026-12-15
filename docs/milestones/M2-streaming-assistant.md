# It Answers: Connecting a Local Model Without Losing Control

*Milestone 2 of Codefarm AI: real answers from Ollama, a Stop button that really stops the GPU, and a short line for a model that can do one thing at a time.*

**Status:** done · 2026-12-15 · [Milestone tracker](../MILESTONES.md) · ADRs [006](../adr/006-llm-gateway.md), [021](../adr/021-one-answer-at-a-time.md)

---

## Introduction

[Milestone 1](M1-accounts-and-conversations.md) built the whole pipeline around a fake model. Replacing it took one new class. Making it behave when things go wrong took the rest of the milestone: a model that isn't installed, one that stops in mid-sentence, a user who changes their mind, and five people asking at once.

---

## The big picture

```mermaid
flowchart LR
    B["Browser"] -- "POST message" --> S["AnswerService"]
    S -- "save, then join" --> Q["InferenceScheduler<br/>1 runs, 4 wait"]
    Q --> R["GenerationRunner<br/>virtual thread"]
    R --> G["LLMGateway<br/>our interface"]
    G --> O["OllamaGateway<br/>Spring AI"]
    O --> L["Ollama<br/>:11434"]
    R --> E["Event buffer"]
    E -- "SSE" --> B
    R --> DB[("Postgres")]

    classDef ui fill:#DBEAFE,stroke:#2563EB,color:#1E3A8A
    classDef app fill:#DCFCE7,stroke:#16A34A,color:#14532D
    classDef edge fill:#EDE9FE,stroke:#7C3AED,color:#4C1D95
    classDef data fill:#FEF3C7,stroke:#D97706,color:#78350F
    class B ui
    class S,Q,R,E app
    class G,O,L edge
    class DB data
```

Spring AI and Reactor exist only inside `OllamaGateway`. Everything else is plain Java that calls, waits and returns.

---

## A Stop button that really stops

Pressing Stop should free the GPU, not just hide the text. Ollama stops when its client closes the connection, so our test checks exactly that. It failed.

The answer ended on our side, but the connection stayed open. Plain `WebClient` did the same, so Spring AI wasn't to blame. With no other HTTP client on the classpath, Spring falls back to Java's own, and cancelling there doesn't close the connection. Without the test, everything would have *looked* right while the model kept writing for nobody. One dependency, Reactor Netty, fixed it.

How to send the signal was the second question:

| Way to stop | Problem |
|---|---|
| Interrupt the thread | On a virtual thread, an interrupt during a database call closes the connection, just when the partial answer must be saved |
| **A `Cancellation` signal** | Each waiting place decides what stopping means: leave the line, or close the connection |

---

## One model, one line

```mermaid
stateDiagram-v2
    [*] --> queued: saved and in line
    queued --> running: its turn
    queued --> cancelled: Stop while waiting
    running --> completed
    running --> cancelled: Stop
    running --> failed: model problem
    running --> interrupted: server stops

    classDef good fill:#DCFCE7,stroke:#16A34A,color:#14532D
    classDef wait fill:#FEF3C7,stroke:#D97706,color:#78350F
    classDef bad fill:#FEE2E2,stroke:#DC2626,color:#7F1D1D
    class completed good
    class queued,running wait
    class cancelled,failed,interrupted bad
```

A waiting answer tells the browser how many are ahead, and counts down. A sixth is refused with "The model is busy", and nothing of it is saved. Joining the line is the last step of the transaction, so a refusal undoes the rest.

Whatever the ending, the text written so far is kept, and **Retry** adds a new version beside it.

---

## Failures that say what to do

| What happened | What the user reads |
|---|---|
| Ollama isn't running | Can't reach the model. Start Ollama, then retry |
| The model isn't installed | Run "ollama pull qwen2.5:7b", then retry |
| The model sends nothing for two minutes | The model stopped responding |
| It breaks off | The model stopped in the middle of its answer |
| The server is shut down | This answer stopped when the server restarted |

A browser test corrected us here. At first all of these shared one error code, and the app told people to start an Ollama that was already running.

---

## What we measured

On this machine, with the real models:

| Check | Result |
|---|---|
| First words of `qwen2.5:7b`, already loaded | 0.2 to 0.5 s |
| Including loading the model | about 3 s |
| `num_ctx` according to Ollama | 16384, as in the catalog |
| First words of the next answer after Stop | 0.2 s |
| `deepseek-r1` on 17 × 23 | 76 s, almost all of it thinking |
| Ctrl+C during an answer | exits in 0.5 s, text saved |
| Requests to other servers when the model returns an image link | none |

---

## How to run and test

```bash
ollama serve             # unless the Ollama app is running
pnpm infra:up
pnpm api:dev             # adds the new columns by itself
pnpm dev:hybrid          # second terminal: http://localhost:5173
```

Try this:

1. Ask something, then ask "What did I just ask you?" It remembers.
2. Ask for a long essay and press **Stop**. The text stays, and **Regenerate** writes a second version.
3. Ask for another long essay, press ⌘K and ask something in the new chat. It waits in line.
4. Choose **DeepSeek R1** and watch it think.
5. Open the stack icon below an answer: queue wait, first token, speed and the real settings.
6. Quit Ollama and send a message. Start it again and press **Retry**.

```bash
pnpm api:test            # 75 backend tests; no Ollama needed
pnpm check               # 172 web unit + contract tests
pnpm e2e                 # 140 browser runs on the mock, plus 4 skipped by design
pnpm e2e:real            # 20 browser runs on Spring Boot with a stand-in for Ollama
```

The stand-in speaks Ollama's protocol over HTTP. The tests therefore cover the real adapter, Spring AI included.

### Where things live

```text
codefarm-ai-backend/src/main/java/in/codefarm/ai/
  llm/LLMGateway, Cancellation, InferenceScheduler   what the application knows about models
  llm/ollama/OllamaGateway                           the only class that uses Spring AI
  assistant/service/AnswerService                    send and regenerate
  assistant/service/GenerationRunner                 the life of one answer
  assistant/service/History                          which messages the model sees
codefarm-ai-backend/src/test/.../support/StubOllama  the stand-in
```

---

## Known limits

- **Long chats lose their beginning.** The model sees the newest messages that fit. Milestone 5 adds summaries and shows what was left out. Until then, the Context tab stays empty.
- **No system prompt yet.** The model answers as it was trained, and doesn't know the date. Milestone 5 as well.
- **Token estimates are rough:** four characters each. For code and some languages that is too low, so a long prompt can still be cut. The answer is then marked as probably cut in the log and the API.
- **The line is in memory** and shared by all users.
- **Still to come:** rename, archive, delete, search and export (3), editing, thumbs, switching versions and changing a chat's model (4).

---

## Interview takeaways

### Concepts to know

- **Anti-corruption layer:** a small interface of your own around a library that changes.
- **Cooperative cancellation:** asking work to stop, and letting it clean up.
- **Backpressure by refusal:** a short line and a clear "busy" instead of endless waiting.
- **Graceful shutdown:** finish or save what is running, then leave.
- **Protocol-level test double:** replace the server, not your own client.

### Questions you might be asked

| Question | Short answer |
|---|---|
| Why wrap Spring AI? | Its types stay in one class, and we own cancelling, errors and tools. |
| How do you know Stop stops the model? | A test server notices when its client leaves. That test failed first. |
| Why not interrupt the thread? | On a virtual thread it can close the database connection that is needed to save the text. |
| Why queue in the application if Ollama has a queue? | Ours has a length, a position to show, and a way out. |
| What if the prompt is too long? | Ollama cuts it silently. We stay below the limit, and compare its token count with our estimate. |

### Talking points

- "The fake model became a real one by replacing a single class."
- "Everything looked right, and the GPU was still working for nobody. A test on the connection found it."
- "Wrong advice is worse than no advice: we told people to start a program that was running."

---

## Conclusion

Codefarm AI now answers, on your own machine, and stays in control: it can be stopped, retried, queued and restarted without losing a word that matters.

**Next: Milestone 3, Everyday chat experience.** Rename, archive, delete, search and export, plus a job queue whose first task is naming your chats.
