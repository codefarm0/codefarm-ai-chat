# Instructions for coding agents

Read before changing code. The plan in `docs/architecture/` is the source of truth for design; `docs/MILESTONES.md` says what is in scope now.

## Rules

- **Work one milestone at a time.** Don't build features from later milestones.
- **Contract first.** Any API change starts in `docs/api/openapi.yaml`, then `pnpm gen:api`. Never hand-write API types; import them from `codefarm-ai-frontend/src/api/types.ts`.
- **The mock must match the contract.** `src/mocks/simulator/simulator.test.ts` validates every stream and response against the spec. Keep it passing.
- **Answers are built by one reducer.** `src/api/accumulate.ts` folds SSE events into an answer for both the mock and the UI. Don't duplicate that logic.
- **Design tokens only.** Use the Tailwind theme colours (`bg-surface`, `text-muted-foreground`, `bg-primary`, …) from `src/styles/index.css`. No raw hex values in components. The mockups are the layout reference.
- **Accessibility:** 44px touch targets, visible focus, labels on icon buttons, `aria-live` for streamed answers.
- **Tests:** add or update Vitest tests for logic and Playwright tests for user flows, including failure paths.
- **Backend structure:** one package per feature under `in.codefarm.ai`, with `controller`, `service`, `repository`, `entity` and `dto` inside it. Other features may use only its top package. `ArchitectureTest` enforces this (ADR 002).
- **Backend data:** Spring Data JDBC for simple access, `JdbcClient` for real queries (ADR 004). Schema changes are new Flyway files; never edit an applied one. Every query on user data filters by `user_id`.
- **Backend tests:** validate each response with `OpenApiContract.assertMatches`. Use Testcontainers, never H2. No test may need a running Ollama.
- **Real or mock:** when the backend finishes a feature, add it to `dev:hybrid` in `package.json` (ADR 020).
- **New endpoints with an id in the path** are checked for ownership by `ChatTest.anotherUserCannotReachAnything`. Add the new id there if it fails for a missing variable.
- Run `pnpm api:test` when the backend changes, and `pnpm e2e:real` when a feature moves from the mock to Spring Boot.
- Run `pnpm check` before finishing, and `pnpm e2e` when UI flows change.
- **Surprising behaviour:** when the user asks why the app behaves in an unexpected way, measure it, then write it up in `docs/explained/` (next number, same structure as `001`) and add it to the index there.
- **Finishing a milestone:** write `docs/milestones/<id>-<name>.md` as a Medium-style article like `F0-web-foundation.md`: title and subtitle, introduction, main sections as needed, colour-styled Mermaid diagrams, how to run and test, known limits, interview takeaways (concepts, likely questions with short answers, talking points), conclusion. Link it from the tracker row and add a log entry.

## Commands

| Command | What it does |
|---|---|
| `pnpm dev` | Web app on :5173 with the mock API |
| `pnpm check` | Generate types, typecheck, unit and contract tests |
| `pnpm e2e` | Playwright end-to-end tests |
| `pnpm e2e:real` | Playwright against Spring Boot with its own empty Postgres (needs Docker) |
| `pnpm gen:api` | Regenerate types from `openapi.yaml` |
| `pnpm infra:up` / `infra:down` | Start or stop Postgres and SeaweedFS (needs `.env`) |
| `pnpm api:dev` | Spring Boot on :8090 |
| `pnpm api:test` | Backend tests (needs Docker) |
| `pnpm dev:hybrid` | Web app with finished features served by Spring Boot |
| `pnpm benchmark` | Compare installed chat models |
