# ADR 007: Spring AI passes tools on; the orchestrator owns the loop

**Status:** accepted · 2026-12-20

## Context

A model that can call tools only asks: it writes a name and arguments. Something has to decide whether the call may run, check the arguments, ask the user where needed, run it with a time limit, record it, and give the result back. Spring AI 2.0 can run tools itself through `ToolCallingAdvisor`, but then the loop, the approvals and the audit live inside the framework, and an answer that waits for a user would hold the model.

Local models make mistakes here. We measured `qwen2.5:7b` and `llama3.1:8b` in `pnpm eval:tools`: both picked the right tool or none 8 times out of 8. Earlier benchmarks saw `llama3.1:8b` call a tool for "Thanks", and `deepseek-r1` ignore tools altogether.

## Decision

- **Spring AI only carries definitions.** The Ollama adapter passes each tool's name, description and JSON schema as a `ToolCallback` whose `call` throws, and returns the model's calls as `ToolCallsRequested`. No Spring AI type leaves the adapter.
- **The loop is in `GenerationRunner`**, at most 4 rounds with tools and 3 calls a round. The fifth request offers no tools, so the model has to answer, and the answer ends with `tool_limit`.
- **The `tools` module decides.** A call to a tool that isn't offered, or with arguments that don't fit its schema, is refused and recorded. The model is told why and may try again. Arguments are checked with the same JSON schema library the contract tests use.
- **Every call is recorded** in `tool_executions`, refused ones too, with what the model wrote and what the user changed.
- **Approval gives the model away.** While a tool waits for the user, the answer leaves the line for the model, and joins it again afterwards without being refused. The server decides when the approval expires (5 minutes). Approve and reject are atomic updates, so two decisions can't both win.
- **Cancel works everywhere.** A running tool's thread is interrupted, and waiting for an approval stops.
- **Tool results are data.** The tools prompt says so. Passages found by `document_search` are numbered after those in the prompt, so they can be cited and checked like them.
- **Tools count in the estimate.** Their instructions and definitions are counted with the user's message, so that the window budget and the learned token ratio stay right.

## Consequences

- Tools are offered only to models with the `tools` capability.
- Each round reads the prompt again. Ollama reuses what it has read, so the cost is mostly the new tool messages.
- Tool results are not budgeted. Each is cut to its tool's limit, and four rounds of the largest fit a 16K window, but not a much smaller one.
- An answer that waits for approval keeps its virtual thread. That is cheap, but a restart loses the wait, and the approval expires.

## Revisit if

Tools with side effects beyond the user's own files arrive, or MCP servers bring tools whose schemas we don't control (Milestone 9).
