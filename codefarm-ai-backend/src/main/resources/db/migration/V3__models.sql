CREATE TABLE models (
    id                text PRIMARY KEY,
    display_name      text    NOT NULL,
    runtime_model     text    NOT NULL,
    capabilities      text[]  NOT NULL,
    context_window    int     NOT NULL CHECK (context_window > 0),
    max_output_tokens int     NOT NULL CHECK (max_output_tokens > 0 AND max_output_tokens < context_window),
    is_default        boolean NOT NULL DEFAULT false,
    is_enabled        boolean NOT NULL DEFAULT true,
    sort_order        int     NOT NULL
);

CREATE UNIQUE INDEX uq_models_one_default ON models (is_default) WHERE is_default;

-- Chosen with evals/reports/chat-models-2026-12-15.md. deepseek-r1 says it supports tools, but doesn't use them.
INSERT INTO models (id, display_name, runtime_model, capabilities, context_window, max_output_tokens, is_default, sort_order)
VALUES ('qwen2.5-7b',  'Qwen 2.5 7B',  'qwen2.5:7b',         '{completion,tools}',    16384, 2048, true,  1),
       ('llama3.1-8b', 'Llama 3.1 8B', 'llama3.1:8b',        '{completion,tools}',    16384, 2048, false, 2),
       ('deepseek-r1', 'DeepSeek R1',  'deepseek-r1:latest', '{completion,thinking}', 16384, 4096, false, 3),
       ('mistral',     'Mistral 7B',   'mistral:latest',     '{completion,tools}',    16384, 2048, false, 4);
