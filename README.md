# Codefarm AI

A local, ChatGPT-style assistant built for learning: React frontend, Spring Boot + Spring AI backend, Ollama for models, all infrastructure in Docker.

- **Plan:** [docs/architecture/codefarm-ai-architecture-and-build-plan.md](docs/architecture/codefarm-ai-architecture-and-build-plan.md)
- **Progress:** [docs/MILESTONES.md](docs/MILESTONES.md), with a doc per finished milestone in [docs/milestones/](docs/milestones/)
- **API contract:** [docs/api/openapi.yaml](docs/api/openapi.yaml)
- **UX mockups:** https://claude.ai/artifact/CeE6FwacHZ7GDgxvXZsnCw

## Status

Phase B, frontend first. The web app runs entirely against an in-browser mock API (MSW) built from the contract. The backend arrives in Phase C and replaces the mock feature by feature.

## Prerequisites

- Node 22+ and pnpm 10 (`corepack enable`)
- From Milestone 0: Docker, JDK 25, and Ollama running natively

## Run

```bash
pnpm install
pnpm dev            # http://localhost:5173, mock API on
```

Open the mock toolbar (the flask button, bottom right on desktop, top right on phones) to choose what the next answer does: reasoning, tools, approval, dropped connection, server restart, Ollama down, and more.

To use the real backend instead (Phase C): `VITE_API_MOCK=false pnpm dev`. Requests then go through the Vite proxy to Spring Boot on port 8080.

## Test

```bash
pnpm check          # regenerate API types, typecheck, unit + contract tests
pnpm e2e            # Playwright, desktop and phone sizes (first run: pnpm --filter web exec playwright install chromium)
pnpm build     # production build  
```

## Change the API

1. Edit `docs/api/openapi.yaml`.
2. `pnpm gen:api` regenerates `apps/web/src/api/schema.gen.ts`.
3. Update the mock in `apps/web/src/mocks/` until `pnpm check` passes.

Never hand-write API types.

## Layout

```text
apps/web/            Vite + React + TypeScript
  src/api/           typed client, SSE helpers, generated contract types
  src/mocks/         MSW handlers, mock db (saved to localStorage), generation simulator, dev toolbar
  src/features/      UI by feature
  e2e/               Playwright tests
docs/
  architecture/      the plan
  api/               openapi.yaml
  adr/               architecture decision records
  MILESTONES.md      progress tracker
```
