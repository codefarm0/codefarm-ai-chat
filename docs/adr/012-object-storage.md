# ADR 012: SeaweedFS behind `ObjectStorage`

**Status:** accepted · 2026-12-17

## Context

Uploaded originals must survive restarts, so that chunks and embeddings can be rebuilt. MinIO's community repository is archived. We tried SeaweedFS 4.58 in a container: its `mini` mode was ready in 5 seconds, used about 140 MB of memory, kept files across a restart, and refused requests without a key or with a wrong one.

## Options

- **In Postgres:** nothing to add, but large files bloat the database and its backups.
- **A folder on disk:** simplest, but it teaches nothing about object storage and ties the app to one machine.
- **An S3 store:** one more container, and an interface that every cloud offers.

## Decision

- Features use `ObjectStorage`, with `put`, `get` and `delete`. Only `storage/s3` knows the AWS SDK.
- SeaweedFS runs in Compose, reachable from this machine only.
- **Keys are `userId/documentId`.** File names are private and may contain anything, so they stay in Postgres.
- **Upload stores the file first, then the row.** If saving the row fails, the file is removed again.
- **Delete removes the row first, and a job removes the file**, with retries. A storage that is down can't keep a deleted file in the list.

## Consequences

- If the server dies between storing the file and saving the row, an unused file stays behind. Nobody can reach it, but it takes up space.
- Files are held in memory while they are uploaded and read. That is fine for 25 MB and one user.
- Backups need both stores (Milestone 12).

## Revisit if

Files get much larger, or the app moves to a cloud with its own S3.
