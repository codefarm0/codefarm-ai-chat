# ADR 028: Assistants as a prompt layer and a tool policy, diagrams drawn strictly

**Status:** accepted · 2026-12-29

## Context

Milestone 11 adds assistants: a Tutor, an Interview Coach, and the user's own, each with instructions, an optional default model and the tools it may use. The contract and the web app for them were written in Milestone F4, against the mock. Four questions were left open:

- **Where do an assistant's instructions go** in the prompt, and how do they rank against the server's own rules and the user's custom instructions?
- **How is a tool policy enforced** so that an assistant can't exceed it, even if the model asks for a tool by name?
- **How do built-in assistants change** without changing answers already given?
- **How is a model's Mermaid diagram drawn safely**, and what happens when it doesn't parse? Local models often write broken Mermaid.

## Decision

**An assistant is a layer of the system prompt, right after who the model is.** The system message is: the general prompt, the assistant, the rules for sources and tools, then custom instructions, memories, project instructions and earlier-conversation notes. It comes before the tool rules so that those rules still apply, and before the user's custom instructions, which describe the user rather than the role. It counts in the manifest's `system_instructions` layer.

**Built-in prompts are files, and their version is recorded.** Tutor and Interview Coach are rows with `user_id` null and a `prompt` naming a file, such as `prompts/tutor@v1.md`. A change is a new file, `@v2`, and a new migration pointing at it. Each answer records `assistant_id`, and `promptVersion` becomes, for example, `system/general@v1+assistant/tutor@v1+tools@v2`. So an answer can always be traced to the exact text the model saw. A user's own assistant is recorded as `assistant/custom`, and its instructions are wrapped in `<assistant_instructions>`, with a line saying they don't override the rules above. They are the user's, not ours.

**The tool policy is checked twice in the server.** `ToolPolicy` is built from the assistant's `allowedTools` when an answer starts. Tools outside it are never offered to the model. If the model names one anyway, from an earlier answer in the chat or because a document told it to, the call fails with `NOT_ALLOWED`, is recorded in the audit, and the model is told to answer without it. The general assistant, `assistantId: null`, keeps every tool, MCP ones included. A policy may list only built-in tools: MCP servers come from a file on the server and may change, so they belong to the general assistant.

**Assistants are looked up when the answer starts, not when the chat is opened.** A chat stores its `assistant_id`. Changing it in a chat applies to the next answer and keeps the chat's model, so Ollama doesn't load another one. A deleted assistant leaves its chats with the general one (`ON DELETE SET NULL`). A chat's model comes from the request, then the assistant's default, then the user's.

**Diagrams are drawn by Mermaid in strict mode, sanitised again, and fall back to code.** A ```` ```mermaid ```` block is code while the answer streams. When it is finished, Mermaid is loaded (it is large, so only then), parses the code, and renders with `securityLevel: 'strict'` and text labels, not HTML. The SVG then goes through DOMPurify's SVG profile before it reaches the page. If parsing fails, the block stays as code, with "Couldn't draw this diagram" and Mermaid's first line of error. The rest of the answer is unaffected. Colours come from the design tokens, read when the diagram is drawn.

**Evals check the prompts, not whole chats.** `pnpm eval:assistants` sends five short chats to Ollama with the server's system prompt and applies simple checks: the Tutor asks before answering, gives the code when asked twice, answers a plain fact; the Coach asks one question and doesn't give feedback yet; its feedback has the five headings and a diagram that Mermaid parses. One model by default, in under 20 seconds.

## Consequences

- An assistant can't use a tool it wasn't given. A test asks for one by name and checks that it is refused and recorded.
- A built-in prompt can be improved without changing old answers, and the eval runs before the new version is used.
- In the eval, qwen2.5:7b passed 5 of 5. llama3.1:8b passed 4 of 5: its feedback diagram used `-->|label|>`, which doesn't parse. In the app, that shows as code with a note.
- A user's assistant can't take MCP tools. Add them to the general assistant, or ask for a built-in tool.
- A chat with a deleted assistant changes behaviour quietly. The header shows "General".
- A diagram drawn in one theme keeps its colours if the theme changes, until the page is reloaded.

## Revisit if

- Users want MCP tools in their own assistants. Then a policy needs server and tool names, and a rule for tools that disappear.
- A built-in assistant needs more than a prompt, such as its own memory or a fixed model. Then it becomes code, not a row.
- Mermaid's strict mode lets something through. Then render in a sandboxed iframe instead.
