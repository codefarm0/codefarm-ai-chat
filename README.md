# Codefarm AI

A local, ChatGPT-style assistant built for learning: React frontend, Spring Boot + Spring AI backend, Ollama for models, all infrastructure in Docker.

- **Plan:** [docs/architecture/codefarm-ai-architecture-and-build-plan.md](docs/architecture/codefarm-ai-architecture-and-build-plan.md)
- **Progress:** [docs/MILESTONES.md](docs/MILESTONES.md), with a doc per finished milestone in [docs/milestones/](docs/milestones/)
- **API contract:** [docs/api/openapi.yaml](docs/api/openapi.yaml)
- **UX mockups:** https://claude.ai/artifact/CeE6FwacHZ7GDgxvXZsnCw

## Status

Phase C. The web app is complete and runs on an in-browser mock API (MSW) built from the contract. The Spring Boot backend now replaces that mock feature by feature. So far it serves accounts, settings, conversations with branches, search and export, and streamed answers from Ollama, with summaries once a chat outgrows the model. Uploaded files are read and can be searched. Models can use tools: a calculator, the time, your files, web search and the page reader, and the tools of MCP servers you allow. Memories are saved when you say "Remember that…", suggested after chats for you to accept, and used in other chats when they are relevant. See the [tracker](docs/MILESTONES.md).

## Prerequisites

- Node 22+ and pnpm 10 (`corepack enable`)
- For the backend: Docker, JDK 25, and [Ollama](https://ollama.com) running natively

## Run

**Web app only.** No Docker, Java or Ollama needed:

```bash
pnpm install
pnpm dev            # http://localhost:5173, everything mocked
```

**With the backend:**

```bash
cp .env.example .env     # once; change the password if you like
ollama serve             # unless the Ollama app is already running
ollama pull nomic-embed-text   # once; reads your files for the search
pnpm infra:up            # Postgres on 5433, SeaweedFS (file storage) on 8333, SearXNG (web search) on 8888
pnpm api:dev             # Spring Boot on http://localhost:8090, leave it running
pnpm dev:hybrid          # in a second terminal: finished features real, the rest mocked
```

Create an account in the app, and your chats are saved in Postgres and your files in SeaweedFS. Answers come from your local Ollama models, use your files and cite them. Projects group chats, files and instructions. Check the server with `curl localhost:8090/api/v1/health`. `pnpm infra:down` stops them and keeps their data.

**Web search** goes through SearXNG on this machine, which asks the search engines; the words of a search leave the machine. Without SearXNG, set `codefarm.web.search-url=` (empty) in `.env` and no web tools are offered. **MCP servers:** copy `mcp-servers.example.yaml` to `mcp-servers.yaml` and restart the API. Only servers listed there are used; Settings → Tools shows their tools. If a port is taken, change it in `.env`. If you change `API_PORT`, also start the web app with `API_URL=http://localhost:<port>`.

Open the mock toolbar (the flask button, bottom right on desktop, top right on phones) to choose what the next answer does: reasoning, tools, approval, dropped connection, server restart, Ollama down, and more.

To choose the real features yourself: `VITE_API_REAL=system,auth pnpm dev`. `VITE_API_MOCK=false` turns the mock off completely.

## Test

```bash
pnpm check          # regenerate API types, typecheck, unit + contract tests
pnpm e2e            # Playwright, desktop and phone sizes (first run: pnpm --filter codefarm-ai-frontend exec playwright install chromium)
pnpm e2e:real       # the same browser, against Spring Boot with its own empty Postgres (needs Docker)
pnpm build          # production build
pnpm api:test       # backend tests; needs Docker, starts its own Postgres and SeaweedFS
pnpm benchmark      # compares the installed chat models, takes 10 minutes or more
pnpm eval:context   # does a long chat still know its beginning? real model, needs Docker, about 2 minutes
CORPUS_DIR=<folder of Markdown lessons> pnpm eval:retrieval   # do answers cite the right file? real model, needs Docker, about 3 minutes
pnpm eval:tools                                              # do models pick the right tool, or none? real models, needs Docker, about 5 minutes
pnpm eval:tools --no-mcp --no-web llama3.1-8b                # the same with fewer tools, to see what each costs
pnpm eval:memory                                             # which memories fit a request, and what models suggest; real models, under a minute
pnpm eval:assistants                                         # do Tutor and Interview Coach behave as their prompts say? one real model, under 20 seconds
```

## Change the API

1. Edit `docs/api/openapi.yaml`.
2. `pnpm gen:api` regenerates `codefarm-ai-frontend/src/api/schema.gen.ts`.
3. Update the mock in `codefarm-ai-frontend/src/mocks/` until `pnpm check` passes.
4. Implement it in `codefarm-ai-backend`, with a contract test for each response.

Never hand-write API types.

## Layout

```text
codefarm-ai-frontend/  Vite + React + TypeScript
  src/api/             typed client, SSE helpers, generated contract types
  src/mocks/           MSW handlers, mock db (saved to localStorage), generation simulator, dev toolbar
  src/features/        UI by feature
  e2e/                 Playwright tests
codefarm-ai-backend/   Spring Boot (Java 25): one package per feature, then controller/service/repository
infrastructure/        Docker Compose for local development
evals/                 model benchmark and context evaluation: scenarios and reports
docs/
  architecture/        the plan
  api/                 openapi.yaml
  adr/                 architecture decision records
  explained/           surprising behaviour, measured and explained
  MILESTONES.md        progress tracker
```
