-- One row per attempt to produce an answer.
CREATE TABLE generations (
    id                      uuid PRIMARY KEY,
    user_id                 uuid        NOT NULL REFERENCES users ON DELETE CASCADE,
    conversation_id         uuid        NOT NULL REFERENCES conversations ON DELETE CASCADE,
    assistant_message_id    uuid        NOT NULL REFERENCES messages ON DELETE CASCADE,
    model_id                text        NOT NULL REFERENCES models,
    status                  text        NOT NULL CHECK (status IN
                                ('QUEUED', 'RUNNING', 'AWAITING_APPROVAL', 'COMPLETED', 'FAILED', 'CANCELLED', 'INTERRUPTED')),
    finish_reason           text,
    error_code              text,
    error_detail            text,
    prompt_tokens           int,
    completion_tokens       int,
    estimated_prompt_tokens int,
    queued_at               timestamptz NOT NULL,
    started_at              timestamptz,
    first_token_at          timestamptz,
    completed_at            timestamptz
);

CREATE INDEX idx_generations_message ON generations (assistant_message_id);

CREATE UNIQUE INDEX uq_active_generation_per_conversation ON generations (conversation_id)
    WHERE status IN ('QUEUED', 'RUNNING', 'AWAITING_APPROVAL');
