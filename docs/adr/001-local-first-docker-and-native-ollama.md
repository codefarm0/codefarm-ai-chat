# ADR 001: Local only, infrastructure in Docker, Ollama native

**Status:** accepted · 2026-12-15

## Context

This is a learning project on one Mac. It needs a database now, and object storage, web search and dashboards later. It also needs a GPU for the models.

## Options

1. Everything in Docker, models included.
2. Everything installed on the machine.
3. Infrastructure in Docker, with Ollama, the API and the web app on the host.

## Decision

Option 3. Docker Desktop on macOS can't give a container access to the Apple GPU, so Ollama has to run natively. The API and web app run on the host for fast restarts and easy debugging.

Every port is bound to `127.0.0.1`. Postgres uses **5433** and the API **8090**, because 5432 and 8080 are commonly taken, and were on this machine. Both can be changed in `.env`.

## Consequences

- `pnpm infra:up` is the only setup step for infrastructure.
- A container that needs a model reaches it at `host.docker.internal:11434`. Checked with `pnpm infra:check-ollama`.
- Ollama must be started separately. `/api/v1/health` says when it isn't running.

## Revisit if

The project is hosted, or Docker gains GPU access on macOS.
