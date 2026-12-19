-- Groups chats and files, with instructions for every chat in it.
CREATE TABLE projects (
    id           uuid PRIMARY KEY DEFAULT uuidv7(),
    user_id      uuid        NOT NULL REFERENCES users ON DELETE CASCADE,
    name         text        NOT NULL,
    instructions text        NOT NULL DEFAULT '',
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_projects_user ON projects (user_id);

-- Deleting a project keeps its chats and moves its files to the library.
ALTER TABLE conversations ADD COLUMN project_id uuid REFERENCES projects ON DELETE SET NULL;
CREATE INDEX idx_conversations_project ON conversations (project_id) WHERE project_id IS NOT NULL;

-- Where a file was added decides which chats may use it (ADR 018):
--   for_chat           only the chat it was sent in; conversation_id is null until then
--   project_id         every chat in that project
--   neither            every chat (the library)
ALTER TABLE documents
    ADD COLUMN for_chat        boolean NOT NULL DEFAULT false,
    ADD COLUMN project_id      uuid REFERENCES projects ON DELETE SET NULL,
    -- The application deletes these files first, to remove their originals too. The cascade is a safety net.
    ADD COLUMN conversation_id uuid REFERENCES conversations ON DELETE CASCADE,
    -- Files sent in a temporary chat aren't listed.
    ADD COLUMN in_temporary    boolean NOT NULL DEFAULT false,
    ADD CONSTRAINT documents_chat_or_project CHECK (NOT (for_chat AND project_id IS NOT NULL)),
    ADD CONSTRAINT documents_chat_files_only CHECK (conversation_id IS NULL OR for_chat);

-- Names are unique per project and in the library, and chat files may share one. Checked by the
-- application under a lock, because deleting a project moves its files into the library, where a
-- unique index would make the delete fail.
ALTER TABLE documents DROP CONSTRAINT documents_user_id_file_name_key;
CREATE INDEX idx_documents_names ON documents (user_id, file_name);
CREATE INDEX idx_documents_project ON documents (project_id) WHERE project_id IS NOT NULL;
CREATE INDEX idx_documents_conversation ON documents (conversation_id) WHERE conversation_id IS NOT NULL;
CREATE INDEX idx_documents_unsent ON documents (created_at) WHERE for_chat AND conversation_id IS NULL;
