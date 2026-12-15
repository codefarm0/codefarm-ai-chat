# ADR 020: Replacing the mock one feature at a time

**Status:** accepted · 2026-12-15

## Context

The web app is finished and runs on the MSW mock (ADR 014). The backend arrives over a dozen milestones. The only switch was `VITE_API_MOCK`, all or nothing, so the app would have been unusable with the real API until the last milestone.

## Options

1. Keep one switch, and test the backend without the UI until it is complete.
2. Have Spring Boot return stub data for everything it doesn't implement. That is a second mock to maintain.
3. Let chosen requests pass through the mock to Spring Boot.

## Decision

Option 3. `VITE_API_REAL` lists the features Spring Boot serves, for example `system,auth`. Their requests pass through MSW to the Vite proxy, and the mock answers the rest. `pnpm dev:hybrid` sets the list to whatever is finished.

**Features are groups, with dependencies.** Real chats and mock sign-in would refer to ids the other side doesn't know. `src/mocks/realFeatures.ts` therefore says what each feature needs, and a wrong list stops the app with a message such as `"chat" also needs auth`.

**The contract guards both sides.** One test fails if an endpoint in `openapi.yaml` belongs to no feature. On the server, another fails if a controller serves a path the contract doesn't have.

## Consequences

- Every backend milestone can be used in the real app on the day it is finished.
- When sign-in is real, the mock treats everyone as signed in, because it can't read the server's cookie.
- In a mixed app, mock features can't refer to real data. For example, a chat can't be moved into a mock project.
- Playwright always runs on the full mock. Milestone 1 adds a small set of journeys against the real API.
- The mock is removed from a feature's path, not from the code. It stays useful for failure scenarios.

## Revisit if

All features are real. Then the mock serves tests only, and the switch can go.
