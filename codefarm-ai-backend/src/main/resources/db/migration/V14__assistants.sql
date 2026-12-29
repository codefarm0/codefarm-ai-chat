-- Named sets of instructions with an optional model and a tool policy (Milestone 11, ADR 028).
-- A built-in assistant has no owner, and its instructions are a versioned prompt file.
CREATE TABLE assistants (
    id               uuid PRIMARY KEY DEFAULT uuidv7(),
    user_id          uuid REFERENCES users ON DELETE CASCADE,
    name             text        NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
    description      text        NOT NULL DEFAULT '' CHECK (char_length(description) <= 160),
    -- Empty for a built-in one, whose instructions are in prompts/<prompt>.md.
    instructions     text        NOT NULL DEFAULT '' CHECK (char_length(instructions) <= 4000),
    prompt           text,
    default_model_id text REFERENCES models ON DELETE SET NULL,
    -- An allowlist of built-in tool names. Tools not in it are never offered, and refused if asked for.
    allowed_tools    text[]      NOT NULL DEFAULT '{}',
    created_at       timestamptz NOT NULL DEFAULT now(),
    updated_at       timestamptz NOT NULL DEFAULT now(),
    CHECK ((user_id IS NULL) = (prompt IS NOT NULL))
);

CREATE INDEX assistants_user ON assistants (user_id, lower(name));

-- The same ids as the mock's, so that links and tests mean the same assistant on both.
INSERT INTO assistants (id, name, description, prompt, allowed_tools) VALUES
    ('00000000-0000-4000-8000-0000000000e1', 'Tutor',
     'Guides you with hints and questions instead of giving the answer straight away.',
     'tutor@v1', '{document_search}'),
    ('00000000-0000-4000-8000-0000000000e2', 'Interview Coach',
     'Runs a system-design or low-level-design interview, then gives structured feedback.',
     'interview-coach@v1', '{}');

-- Who answers next. Deleting an assistant leaves its chats with the general one.
ALTER TABLE conversations ADD COLUMN assistant_id uuid REFERENCES assistants ON DELETE SET NULL;
-- Who answered.
ALTER TABLE generations ADD COLUMN assistant_id uuid REFERENCES assistants ON DELETE SET NULL;
