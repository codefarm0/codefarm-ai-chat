# ADR 005: Hybrid retrieval in PostgreSQL

**Status:** accepted · 2026-12-17

## Context

Questions about technical files come in two kinds. "How do I keep members after a restart?" shares no word with its answer on static membership. `group.instance.id` is an exact name, which embeddings blur. We measured on the development machine:

- `nomic-embed-text` embeds about 14 chunks of 500 tokens per second.
- It takes at most 2048 tokens. By default, Ollama cuts longer texts without an error. With `truncate: false` it refuses them.
- Postgres' own ranking gives a common word as much weight as a rare one. With it, word search had the right file in its top three for 2 of 8 questions about our own docs. Weighted by rarity, it was 5 of 8.

## Options

- **Vector search only:** simple, but weak for exact names.
- **A search engine beside Postgres:** better ranking, but a second store to keep in step and to secure.
- **Both searches in Postgres:** one database, one transaction, one `user_id` filter.

## Decision

- **pgvector and full-text search in one query.** Each returns its best 30. Reciprocal rank fusion joins them: `1 / (60 + rank)` from each list. It needs no common scale.
- **HNSW index with `hnsw.iterative_scan = 'relaxed_order'`.** The index covers all users and filters afterwards. Without this setting, a user could get too few results because others have closer passages.
- **`english` configuration.** It drops words such as "how" and "the", which would decide the ranking of a question. Any word may match, and rare ones count more.
- **Chunks of at most 500 tokens** that break at headings, then paragraphs, lines and sentences. Sections under 100 tokens are joined. A split section repeats about 60 tokens.
- **The heading is embedded with the text**, because "It is 8090" means little without "Setup > Ports".
- **One table per vector size**, and the model's name on each row.
- **Without Ollama, search goes on with words only**, and the response says so (`byMeaning: false`).

## Consequences

- A deleted document takes its chunks and embeddings with it, through foreign keys.
- A vector search always returns something, even if nothing fits. Milestone 7 has to decide when a passage is good enough to use.
- Words are counted per user to weigh them, which costs more the more files a user has.
- In a first check, the combined search found 6 of 8, no more than meaning alone. Eight questions prove little; Milestone 7 brings a proper evaluation.

## Revisit if

The evaluation in Milestone 7 shows a benefit from a reranker, from the `simple` configuration, or from other chunk sizes.
