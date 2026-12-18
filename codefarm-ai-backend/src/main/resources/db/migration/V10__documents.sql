-- Uploaded files. The original is in the file storage under storage_key.
CREATE TABLE documents (
    id           uuid PRIMARY KEY DEFAULT uuidv7(),
    user_id      uuid        NOT NULL REFERENCES users ON DELETE CASCADE,
    file_name    text        NOT NULL,
    mime_type    text        NOT NULL,
    size_bytes   bigint      NOT NULL,
    storage_key  text        NOT NULL UNIQUE,
    status       text        NOT NULL DEFAULT 'PROCESSING' CHECK (status IN ('PROCESSING', 'READY', 'FAILED')),
    stage        text        DEFAULT 'QUEUED' CHECK (stage IN ('QUEUED', 'EXTRACTING', 'CHUNKING', 'EMBEDDING')),
    -- New for every attempt, so that work left over from an earlier one changes nothing.
    run_id       uuid        NOT NULL DEFAULT uuidv7(),
    page_count   int,
    chunks_total int,
    chunks_done  int         NOT NULL DEFAULT 0,
    error_code   text,
    error_detail text,
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now(),
    CHECK ((status = 'PROCESSING') = (stage IS NOT NULL)),
    UNIQUE (user_id, file_name)
);

-- The passages a search returns. user_id is repeated here so that every search can filter by it.
CREATE TABLE document_chunks (
    id            uuid PRIMARY KEY DEFAULT uuidv7(),
    user_id       uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    document_id   uuid NOT NULL REFERENCES documents ON DELETE CASCADE,
    chunk_index   int  NOT NULL,
    content       text NOT NULL,
    heading       text,
    page          int,
    -- 'english' leaves out words like "how" and "the", which would otherwise decide the ranking of a
    -- question. Words it doesn't know, in other languages too, stay as they are.
    search_vector tsvector GENERATED ALWAYS AS (
        to_tsvector('english', search_words(coalesce(heading, '') || ' ' || content))) STORED,
    UNIQUE (document_id, chunk_index)
);

CREATE INDEX idx_chunks_user ON document_chunks (user_id);
CREATE INDEX idx_chunks_search ON document_chunks USING gin (search_vector);

-- A model with another dimension gets its own table.
CREATE TABLE chunk_embeddings_768 (
    chunk_id  uuid PRIMARY KEY REFERENCES document_chunks ON DELETE CASCADE,
    model     text        NOT NULL,
    embedding vector(768) NOT NULL
);

CREATE INDEX idx_embeddings_cosine ON chunk_embeddings_768 USING hnsw (embedding vector_cosine_ops);
