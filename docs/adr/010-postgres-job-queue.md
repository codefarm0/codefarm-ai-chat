# ADR 010: Background jobs in Postgres

**Status:** accepted · 2026-12-15

## Context

Some work should happen after an answer, without anybody waiting for it: naming a chat now, summaries and document processing later. It must survive a restart, and its failures must never reach the chat.

## Options

1. `@Async` methods. No code to write, but a restart loses the work.
2. Redis or RabbitMQ. Made for it, but one more service to run, and the work can't be saved together with the data it belongs to.
3. A table in Postgres.

## Decision

Option 3: one table, one worker, about 150 lines.

- **Enqueue in the same transaction** as the data. Either the answer and its job are both saved, or neither is.
- **Claim with `FOR UPDATE SKIP LOCKED`.** Several workers can ask at once and never get the same job.
- **A lease instead of a lock.** A claimed job is marked as running, and no transaction stays open. After five minutes the job counts as left behind by a crash, and is due again.
- **Retries** after 10, 40, 90 and 160 seconds. After the fifth attempt the job stays as `FAILED`, with its last error.
- **Postponing is not failing.** A title gives way to an answer and tries again two seconds later, without using up an attempt.
- **A dedupe key** keeps the same work from waiting twice.

## Consequences

- A job can run twice, if the server stops between the work and the delete. Handlers must allow for that.
- The payload holds ids only, so deleting a chat leaves none of its text behind.
- The worker asks once a second, which costs one indexed query.

## Revisit if

Jobs number in the thousands per minute, or must start within milliseconds.
