# ADR 023: Settings are their own module, and custom instructions are a system message

**Status:** accepted · 2026-12-16

## Context

Two features act on what a user has set: new chats use their default model, and every answer follows their custom instructions. Small models easily confuse who is speaking: "I am a Java developer" can be read as a role for the model.

## Decision

**A `settings` module** owns the table and the endpoint. Others see only `UserPreferences`, which answers two questions: which model for a new chat, and which instructions. It depends on the model catalog and nothing depends on it in a circle.

**The instructions are a system message**, built when an answer starts and never saved in the chat. It says whose words they are: "I" is the user, "you" is the assistant.

**They count.** Their tokens are taken off the room for messages before the history is cut, and before a message is refused as too large.

**Titles don't get them.** "Answer like a pirate" shouldn't name chats.

## Consequences

- A change applies from the next answer on, in old chats too.
- The prompt of an old answer can't be reconstructed yet. Milestone 5 stores a context manifest.
- A default model that is switched off later falls back to the server's default, and settings show "Automatic".
- A user without a row has the defaults, so registration knows nothing about settings.

## Revisit if

Projects and assistants bring instructions of their own (Milestones 7 and 11). Then the order between them matters.
