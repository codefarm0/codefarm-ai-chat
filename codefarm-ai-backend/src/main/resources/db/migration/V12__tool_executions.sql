-- Every tool call a model asks for, also the refused ones: the audit trail of Milestone 8.
CREATE TABLE tool_executions (
    id               uuid PRIMARY KEY DEFAULT uuidv7(),
    user_id          uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    generation_id    uuid        NOT NULL REFERENCES generations (id) ON DELETE CASCADE,
    name             text        NOT NULL,
    -- What the model wrote, also when it wasn't valid.
    arguments        jsonb       NOT NULL,
    -- What ran, if the user changed the arguments before approving.
    edited_arguments jsonb,
    status           text        NOT NULL
        CHECK (status IN ('AWAITING_APPROVAL', 'RUNNING', 'SUCCEEDED', 'FAILED', 'REJECTED', 'EXPIRED', 'CANCELLED')),
    -- Why it was refused or failed, for example UNKNOWN_TOOL or INVALID_ARGUMENTS.
    error_code       text,
    error_detail     text,
    summary          text,
    expires_at       timestamptz,
    decided_at       timestamptz,
    duration_ms      integer,
    created_at       timestamptz NOT NULL DEFAULT now(),
    completed_at     timestamptz
);

CREATE INDEX tool_executions_generation ON tool_executions (generation_id);
CREATE INDEX tool_executions_waiting ON tool_executions (expires_at) WHERE status = 'AWAITING_APPROVAL';
