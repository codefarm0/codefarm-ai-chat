# ADR 027: Memory saved by the server, found by meaning, suggested for approval

**Status:** accepted · 2026-12-29

## Context

Milestone 10 lets the assistant reuse what it learned about the user in other chats. ADR 019 put the rules in the contract: a suggestion is a `candidate` until the user accepts it, the global switch stops use and creation, and temporary chats never create memories. Three questions were left open:

- **Who saves a memory** when the user says "remember that…"? A model can be told to call a tool, but small models miss it, and a web page can ask for it too.
- **Which memories go into a prompt?** All of them is simple, costs tokens on every question, and adds noise. The plan says by relevance.
- **How much can a 7B model be trusted to suggest?** It writes "Prefers programming" for a line of Python.

## Decision

**The server recognises "remember that…", not the model.** A message that starts with "Remember (that)", optionally after "please", and isn't a question saves an active memory at once. The user sees a `save_memory` tool card and a fixed reply, and the model isn't called. So it works the same with every model, costs no inference, and only the user's own words can save a memory: a web page or a file can't. The mock has had the same rule since F4.

**Memories are found by meaning, with a threshold.** Each memory gets a `nomic-embed-text` vector the first time it could be used, so writing one never waits for Ollama. A request is embedded as a question, and only active memories with cosine similarity of at least `codefarm.memory.min-similarity` (0.55) are used, at most 5, best first, within 3% of the window. If the embedding model can't be used, memories that share a meaningful word with the request are used instead, so chat never breaks because of memory. A user has tens of memories, so every query reads all of theirs, without a vector index.

**The threshold favours precision.** `pnpm eval:memory` showed that this model puts everything between 0.40 and 0.65. At 0.55, 5 of 9 memories that belong to a request were found and 3 of 87 that don't were added. At 0.60, no wrong ones were added and only 4 of 9 were found. A memory in the wrong place is worse than a missing one: the model follows it, and the user doesn't know why. All three wrong ones were next to a request that had a related memory. Unrelated questions got none at 0.55.

**Memories go into the system message**, after the custom instructions, in a `<memories>` block that says to use one only where it helps and not to mention it otherwise. The user wrote or accepted each one, so they are instructions about the user, not untrusted data. The manifest's `memories` layer counts the used ones, out of the active ones.

**Suggestions come from the user's message only, never the answer.** An answer can repeat a web page, a file or a tool's output, and none of those may decide what is remembered. A job, `extract_memory_candidates`, runs while no answer waits, with the model that answered. It is only queued when the message says something about the writer: a capital "I", "my", "we" or "our". Most questions don't, so most answers cost nothing extra. The model's lines are then filtered by the server:

- each suggestion must share a meaningful word with the message, which removes invented ones;
- secrets (passwords, keys, card numbers, long random strings) are never kept, from suggestions or from anywhere else;
- special categories (health, religion, politics, sexuality and similar) are never suggested, though a user may add one by hand;
- a suggestion with the same words as an existing memory is dropped, and at most 3 come from one message.

**Suggestions are never used until accepted**, as ADR 019 said. Automatic activation waits for evals that show it is reliable, as the plan said.

**Memories don't store categories, confidence or expiry dates**, which the plan's table had. Nothing uses them yet, and ADR 019's contract has none.

## Consequences

- "Remember that…" works with every model, including those without tools, and in under a second.
- A message such as "Can you remember that I…" isn't recognised. The user can add the memory under Settings, or say "Remember that…".
- Memory adds one embedding call to each answer, for users who have active memories. Without the embedding model, memories are matched by their words, which finds fewer.
- Style preferences such as "Prefers short answers" are rarely close to a question in meaning. They belong in custom instructions, which go into every prompt.
- A small model's suggestions still need a person. In the eval, qwen2.5:7b was right on 8 of 8 messages and llama3.1:8b on 5 of 8. The server's rules caught two of llama's three mistakes. The third, a colleague's name, would become a suggestion that the user dismisses.
- The threshold suits nomic-embed-text only. Another embedding model needs the eval run again and its own value.

## Revisit if

- Users have hundreds of memories. Then add an HNSW index, or filter by words first.
- Suggestions are accepted almost always in the eval and in use. Then consider activating them automatically.
- The same suggestion comes back after being dismissed. Then store dismissed ones (ADR 019).
