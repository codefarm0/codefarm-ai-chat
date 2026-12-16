-- Background work. A finished job is deleted, a failed one stays with its last error.
CREATE TABLE jobs (
    id           uuid PRIMARY KEY DEFAULT uuidv7(),
    type         text        NOT NULL,
    payload      jsonb       NOT NULL,
    dedupe_key   text        NOT NULL,
    status       text        NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED', 'RUNNING', 'FAILED')),
    attempts     int         NOT NULL DEFAULT 0,
    max_attempts int         NOT NULL DEFAULT 5,
    run_after    timestamptz NOT NULL DEFAULT now(),
    locked_at    timestamptz,
    last_error   text,
    created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_jobs_waiting ON jobs (run_after) WHERE status <> 'FAILED';

-- The same work is never waiting twice.
CREATE UNIQUE INDEX uq_jobs_dedupe ON jobs (type, dedupe_key) WHERE status <> 'FAILED';

-- Postgres reads "group.instance.id" as one host name. Split at ASCII signs, "instance" is found too.
-- Other scripts are left to Postgres, because some use signs inside words.
CREATE FUNCTION search_words(source text) RETURNS text
    LANGUAGE sql IMMUTABLE PARALLEL SAFE
    RETURN regexp_replace(source, '[\x01-\x2F\x3A-\x40\x5B-\x60\x7B-\x7F]+', ' ', 'g');

-- 'simple' changes nothing but case, because chats mix languages and class names.
ALTER TABLE messages
    ADD COLUMN search_vector tsvector GENERATED ALWAYS AS (to_tsvector('simple', search_words(content_text))) STORED;

CREATE INDEX idx_messages_search ON messages USING gin (search_vector);
