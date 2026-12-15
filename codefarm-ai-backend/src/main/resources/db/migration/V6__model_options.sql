ALTER TABLE models
    ADD COLUMN keep_alive text NOT NULL DEFAULT '10m';

-- What the model was asked with, because the catalog can change later.
ALTER TABLE generations
    ADD COLUMN runtime_model text,
    ADD COLUMN num_ctx       int,
    ADD COLUMN keep_alive    text,
    ADD COLUMN truncation    text CHECK (truncation IN ('NONE', 'SUSPECTED'));
