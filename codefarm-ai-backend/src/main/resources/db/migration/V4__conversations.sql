CREATE TABLE conversations (
    id                     uuid PRIMARY KEY DEFAULT uuidv7(),
    user_id                uuid        NOT NULL REFERENCES users ON DELETE CASCADE,
    title                  text        NOT NULL,
    title_source           text        NOT NULL CHECK (title_source IN ('DEFAULT', 'GENERATED', 'USER')),
    status                 text        NOT NULL CHECK (status IN ('ACTIVE', 'ARCHIVED')),
    is_temporary           boolean     NOT NULL,
    default_model_id       text        NOT NULL REFERENCES models,
    active_leaf_message_id uuid,
    created_at             timestamptz NOT NULL,
    updated_at             timestamptz NOT NULL
);

CREATE INDEX idx_conversations_user_updated ON conversations (user_id, updated_at DESC, id DESC);

-- A tree: each message points to the one it follows. Versions of a message share a parent.
CREATE TABLE messages (
    id                uuid PRIMARY KEY DEFAULT uuidv7(),
    conversation_id   uuid        NOT NULL REFERENCES conversations ON DELETE CASCADE,
    parent_message_id uuid,
    client_message_id uuid,
    role              text        NOT NULL CHECK (role IN ('USER', 'ASSISTANT')),
    content           jsonb       NOT NULL,
    content_text      text        NOT NULL,
    status            text        NOT NULL CHECK (status IN
                          ('PENDING', 'STREAMING', 'COMPLETE', 'FAILED', 'CANCELLED', 'INTERRUPTED')),
    model_id          text REFERENCES models,
    generation_id     uuid,
    created_at        timestamptz NOT NULL,
    updated_at        timestamptz NOT NULL,
    UNIQUE (conversation_id, client_message_id),
    UNIQUE (conversation_id, id),
    -- A parent is always in the same conversation.
    FOREIGN KEY (conversation_id, parent_message_id) REFERENCES messages (conversation_id, id) ON DELETE CASCADE
);

CREATE INDEX idx_messages_parent ON messages (conversation_id, parent_message_id);

ALTER TABLE conversations
    ADD FOREIGN KEY (id, active_leaf_message_id) REFERENCES messages (conversation_id, id);
