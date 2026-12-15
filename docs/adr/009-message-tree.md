# ADR 009: Messages form a tree, and content is a list of typed parts

**Status:** accepted · 2026-12-15

## Context

Editing a question or regenerating an answer must never destroy the earlier version. Answers also hold more than text: reasoning, tool calls, citations, files.

## Options

| | Versions | Content |
|---|---|---|
| A list with a position | Copy the whole chat for each version | One text column |
| A list with a version number | Works for the last message only | A table per kind of part |
| **A tree** | A version is another child of the same parent | **A JSON list of typed parts** |

## Decision

A tree in one table. `parent_message_id` points up, and `conversations.active_leaf_message_id` says which branch is shown. A recursive query walks from that leaf to the first message. Versions are simply the children of one parent.

`content` is `jsonb` in the same form the contract uses. `content_text` holds the plain text, for previews now and search later.

The database protects the shape: a foreign key on `(conversation_id, parent_message_id)` makes a parent in another chat impossible.

## Consequences

- The schema already supports branches. Milestone 4 adds only the endpoints for them.
- Reading a chat costs one query, however many versions exist.
- Whether a chat is busy can be read from its active leaf, with no query into another module's table.
- Content inside `jsonb` isn't checked by the database. Java's sealed `ContentPart` and the contract tests do that.

## Revisit if

Chats grow to thousands of messages and loading the whole branch becomes slow.
