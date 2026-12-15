# ADR 004: PostgreSQL with Spring Data JDBC, not JPA

**Status:** accepted · 2026-12-15

## Context

One database holds everything: rows, message trees, full-text search, vectors and the job queue. The open question was how Java talks to it.

## Options

| | Spring Data JDBC | JPA with Hibernate |
|---|---|---|
| Simple create, read, update | Repository interfaces | Repository interfaces |
| When SQL runs | When you call it | At flush, or when a lazy field is read |
| Recursive queries, vectors, `SKIP LOCKED` | Plain SQL | Native queries beside the entity model |
| Entities | Immutable records | Mutable, tracked classes |

## Decision

**Spring Data JDBC** for ordinary create, read, update and delete, and **`JdbcClient`** for the queries that matter most here: the active thread as a recursive query, hybrid search, and claiming jobs. Those would be native SQL under JPA as well, so its main benefit wouldn't apply where the work is.

Flyway owns the schema. Applied migrations are never edited.

## Consequences

- What runs is what is written. There are no lazy loading errors and no surprise updates.
- No change tracking: each save is explicit.
- Spring Data JDBC saves a whole aggregate, so aggregates stay small. Messages are their own aggregate, not a list inside a conversation.
- SQL is tied to Postgres, which was already true because of pgvector. Tests therefore run on the real image through Testcontainers, never on H2.

## Revisit if

The model gains deep object graphs that are edited as a whole.
