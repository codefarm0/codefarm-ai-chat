-- What the assistant may reuse in other chats (Milestone 10, ADR 027). A suggestion is a CANDIDATE
-- until the user accepts it, and is never used before that.
CREATE TABLE memories (
    id                     uuid PRIMARY KEY DEFAULT uuidv7(),
    user_id                uuid        NOT NULL REFERENCES users ON DELETE CASCADE,
    content                text        NOT NULL CHECK (char_length(content) BETWEEN 1 AND 500),
    origin                 text        NOT NULL CHECK (origin IN ('EXPLICIT', 'EXTRACTED')),
    status                 text        NOT NULL CHECK (status IN ('CANDIDATE', 'ACTIVE', 'DISABLED')),
    -- Where it came from. A memory outlives its chat, without the link (ADR 019).
    source_conversation_id uuid REFERENCES conversations ON DELETE SET NULL,
    source_message_id      uuid REFERENCES messages ON DELETE SET NULL,
    -- Null until the embedding model has seen this text. Such a memory is found by its words.
    embedding              vector(768),
    embedding_model        text,
    search_vector          tsvector GENERATED ALWAYS AS (to_tsvector('english', search_words(content))) STORED,
    created_at             timestamptz NOT NULL DEFAULT now(),
    updated_at             timestamptz NOT NULL DEFAULT now(),
    CHECK ((embedding IS NULL) = (embedding_model IS NULL))
);

-- The same memory twice, in any case, is a conflict.
CREATE UNIQUE INDEX memories_same_content ON memories (user_id, lower(content));
-- A user has tens of memories, not millions: a search reads all of theirs, so no vector index.
CREATE INDEX memories_user ON memories (user_id, created_at DESC);
