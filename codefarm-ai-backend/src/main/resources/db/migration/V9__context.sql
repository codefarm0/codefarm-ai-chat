-- What a model gets instead of the messages up to and including this one. Valid on every branch that contains it.
CREATE TABLE conversation_summaries (
    id                 uuid PRIMARY KEY DEFAULT uuidv7(),
    conversation_id    uuid        NOT NULL REFERENCES conversations ON DELETE CASCADE,
    through_message_id uuid        NOT NULL UNIQUE,
    content            text        NOT NULL,
    model_id           text        NOT NULL REFERENCES models,
    prompt_version     text        NOT NULL,
    created_at         timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (conversation_id, through_message_id) REFERENCES messages (conversation_id, id) ON DELETE CASCADE
);

CREATE INDEX idx_summaries_conversation ON conversation_summaries (conversation_id);

-- How far a model's real token counts are from our estimate. Learned from its answers.
CREATE TABLE token_ratios (
    model_id   text PRIMARY KEY REFERENCES models,
    ratio      double precision NOT NULL,
    updated_at timestamptz      NOT NULL DEFAULT now()
);

ALTER TABLE generations
    ADD COLUMN prompt_version   text,
    ADD COLUMN context_manifest jsonb;
