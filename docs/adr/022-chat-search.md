# ADR 022: Chat search matches the start of words

**Status:** accepted · 2026-12-15

## Context

People search their chats for class names, settings and half-remembered words, while typing, in more than one language.

## Decision

Postgres full-text search with a GIN index on a generated column.

- **The `simple` configuration.** It changes only upper and lower case. The `english` one also reduces words to their stem, which suits neither other languages nor class names.
- **Every word is a prefix**, so `rebal` finds "rebalancing" while it is being typed.
- **Split at ASCII signs.** Postgres reads `group.instance.id` as one host name, so a search for `instance` would miss it. Other scripts are left alone: splitting at every sign cut Hindi words in half.
- **Every word must occur somewhere in the chat**, in the title or in any message on any branch.
- Ordered by last activity, as the contract says.

## Consequences

- The middle of a word isn't found: `Consumer` misses `KafkaConsumer`.
- Typing mistakes aren't forgiven.
- The index finds matches of all users before the query filters by owner. That is fine for the few users of a local server.

## Revisit if

Search should understand meaning. Milestone 6 brings embeddings.
