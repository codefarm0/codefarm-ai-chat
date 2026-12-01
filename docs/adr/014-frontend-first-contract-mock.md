# ADR 014: Frontend first against a contract-driven MSW mock

**Status:** accepted · 2026-11-11

## Context

The UI was designed first (UX mockups) and we want to build it before the backend, to settle the user experience early. The risk is that a UI built against made-up data won't match what the backend later returns.

## Options

1. Build the backend first, as originally planned.
2. Build the UI against hand-written fixtures.
3. Build the UI against a mock generated from an API contract, and later test the backend against the same contract.

## Decision

Option 3. `docs/api/openapi.yaml` is written before any screen. The web app's types are generated from it. MSW serves a mock backend in the browser, with a generation simulator that reproduces the hard cases (queueing, reasoning, tools, approvals, dropped connections, cancellation, interruption, errors). A contract test validates every simulated stream and response against the spec.

## Consequences

- The UI can be built and tested end to end with no Docker, Java or Ollama.
- The mock is real code to maintain, and it can drift from the eventual backend. The contract tests on both sides are the guard.
- Backend milestones in Phase C become "switch this feature from the mock to the real API".

## Revisit if

The contract churns so much that keeping the mock in step costs more than building the backend slice directly.
