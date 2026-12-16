-- A user without a row has the defaults.
CREATE TABLE user_settings (
    user_id             uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE,
    custom_instructions text        NOT NULL DEFAULT '',
    default_model_id    text REFERENCES models,
    memory_enabled      boolean     NOT NULL DEFAULT true,
    updated_at          timestamptz NOT NULL DEFAULT now()
);

-- A chat has one owner, so an answer has at most one rating.
CREATE TABLE message_feedback (
    message_id uuid PRIMARY KEY REFERENCES messages ON DELETE CASCADE,
    user_id    uuid        NOT NULL REFERENCES users ON DELETE CASCADE,
    rating     text        NOT NULL CHECK (rating IN ('UP', 'DOWN')),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_conversations_temporary ON conversations (updated_at) WHERE is_temporary;
