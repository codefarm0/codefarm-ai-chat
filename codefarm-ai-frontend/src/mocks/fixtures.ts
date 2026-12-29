/** Scripted text for seed data and simulator scenarios. Matches the UX mockups. */

export const KAFKA_QUESTION = 'How do I avoid long rebalance pauses in Spring Boot Kafka consumers?'

export const KAFKA_REASONING =
  'The user is on Spring Boot, so the answer should use spring.kafka properties. Long pauses usually come from eager rebalancing (every partition revoked) and from slow poll loops that exceed max.poll.interval.ms. Cover the assignor, static membership, and poll sizing.'

export const KAFKA_ANSWER_V1 = `A rebalance pauses consumption while partitions move between members. Two changes remove most of the pause:

1. **Use the cooperative sticky assignor.** Only the partitions that actually move are revoked, so the rest keep processing.
2. **Give each instance a static identity.** With \`group.instance.id\`, a quick restart doesn't trigger a rebalance at all.

\`\`\`properties
spring.kafka.consumer.properties.partition.assignment.strategy=\\
  org.apache.kafka.clients.consumer.CooperativeStickyAssignor
spring.kafka.consumer.properties.group.instance.id=\${HOSTNAME}
spring.kafka.consumer.max-poll-records=100
\`\`\`

Keep each poll loop well under \`max.poll.interval.ms\`, and move slow work off the listener thread.`

export const KAFKA_ANSWER_V2 = `Most long pauses come from **eager** rebalancing: every consumer gives up every partition, then they're reassigned. Switch to \`CooperativeStickyAssignor\` so only moved partitions are revoked, and set \`group.instance.id\` so restarts within \`session.timeout.ms\` don't rebalance.

Also lower \`max-poll-records\` if processing a batch can take longer than \`max.poll.interval.ms\`.`

export const STREAM_ANSWER = `Static membership gives each consumer a stable identity, so a quick restart doesn't look like a member leaving. The broker waits up to \`session.timeout.ms\` for it to come back before rebalancing.

Here's a listener that keeps the poll loop short by handing work to a virtual-thread executor:

\`\`\`java
@KafkaListener(topics = "orders", concurrency = "3")
public void onMessage(ConsumerRecord<String, Order> record, Acknowledgment ack) {
    executor.submit(() -> {
        orderService.process(record.value());
        ack.acknowledge();
    });
}
\`\`\`

A few things to watch:

- **Ordering.** Handing records to an executor gives up per-partition ordering unless you key the work.
- **Commit safety.** Only acknowledge after processing succeeds, or you'll lose records on a crash.
- **Back-pressure.** Bound the executor queue, otherwise a slow downstream fills memory.

If you need strict ordering, keep processing on the listener thread and tune \`max-poll-records\` down instead.`

export const STREAM_REASONING =
  'They asked about static membership. Explain what it does at the broker, then show a concrete Spring listener. Mention ordering and commit trade-offs because handing work off changes both.'

export const TOOLS_ANSWER = `The cooperative sticky assignor became the recommended default in Kafka 3.x [1]. It rebalances incrementally: a first round revokes only the partitions that need to move, and a second round assigns them [2].

In Spring Boot you enable it with one property:

\`\`\`properties
spring.kafka.consumer.properties.partition.assignment.strategy=\\
  org.apache.kafka.clients.consumer.CooperativeStickyAssignor
\`\`\`

All members of a group must support the cooperative protocol before you switch, so roll it out in two deployments [2].`

export const APPROVAL_ANSWER_APPROVED = `Saved. The note **Kafka rebalancing checklist** is in your workspace, with the assignor, static membership and poll-sizing steps.`

export const APPROVAL_ANSWER_REJECTED = `No problem, I didn't save anything. Here's the checklist so you can keep it yourself:

- Switch to \`CooperativeStickyAssignor\`
- Set \`group.instance.id\` per instance
- Keep each poll well under \`max.poll.interval.ms\``

export const APPROVAL_ANSWER_EXPIRED = `The approval request expired, so nothing was saved. Ask again if you'd like me to save the note.`

/** Seeded answer with a table and a remote image, which the UI must not load. */
export const PGVECTOR_ANSWER = `For about 100K chunks, start with **HNSW**. It needs no training step and keeps good recall as you add rows.

| Index | Build | Recall at the same speed | Updates |
|---|---|---|---|
| HNSW | Slower, more memory | Higher | Fine |
| IVFFlat | Fast | Lower | Needs re-clustering |

![HNSW layers diagram](https://example.com/hnsw-layers.png)

\`\`\`sql
CREATE INDEX ON chunk_embeddings_768 USING hnsw (embedding vector_cosine_ops);
\`\`\``

// ---------- Projects, documents and tools (F3) ----------

export const PROJECT_SPRING_ID = '00000000-0000-4000-8000-0000000000a1'
export const PROJECT_INTERVIEW_ID = '00000000-0000-4000-8000-0000000000a2'
export const DOC_REFERENCE_ID = '00000000-0000-4000-8000-0000000000d1'
export const DOC_NOTES_ID = '00000000-0000-4000-8000-0000000000d2'
export const DOC_MCP_ID = '00000000-0000-4000-8000-0000000000d3'
export const DOC_SCAN_ID = '00000000-0000-4000-8000-0000000000d4'
export const DOC_RUNBOOK_ID = '00000000-0000-4000-8000-0000000000d5'

export const PROJECT_INSTRUCTIONS =
  'Prefer Spring AI 2.x APIs and say when an answer applies only to 1.x. Show Java examples with records, and cite the reference PDF when you use it.'

export const DOCUMENTS_ANSWER = `Call the model through \`ChatModel\` and run the loop yourself. It returns the tool requests without executing them, so your code decides what happens next [1].

1. Send the conversation with the tool definitions.
2. If the response has tool calls, check each one against your policy.
3. Run the allowed ones, append the results, and call the model again.

Put a limit on the number of rounds. Local models sometimes ask for the same tool repeatedly [2].`

export const DOCUMENT_CITATIONS = [
  {
    marker: 1,
    sourceType: 'document' as const,
    sourceId: DOC_REFERENCE_ID,
    title: 'spring-ai-reference.pdf',
    locator: 'p. 112',
    snippet: 'When using ChatModel directly, tool calls are returned to the caller. The application is responsible for executing them and for continuing the conversation.',
  },
  {
    marker: 2,
    sourceType: 'document' as const,
    sourceId: DOC_NOTES_ID,
    title: 'tool-calling-notes.md',
    locator: 'Loop limits',
    snippet: 'llama3.1:8b repeated the same call in some runs. Stop after a fixed number of rounds and tell the model why.',
  },
]

export const TOOL_FAILED_ANSWER = `I couldn't open that page: it points to a private address, and the page reader only follows public links.

From what I already know, a session timeout of 45 seconds is the default in recent Kafka versions. Paste the relevant part of the page if you'd like me to check it against your setup.`

export const ATTACHMENT_SNIPPET = 'Placeholder passage. The mock API stores your file but doesn’t read it.'

export const attachmentAnswer = (names: string[]) => `I used the ${names.length === 1 ? 'file' : 'files'} you attached:

${names.map((name, i) => `- **${name}** [${i + 1}]`).join('\n')}

This is the mock API, so the files weren't really read. Only this chat can use them.`

// ---------- Settings, memory and assistants (F4) ----------

export const ASSISTANT_TUTOR_ID = '00000000-0000-4000-8000-0000000000e1'
export const ASSISTANT_COACH_ID = '00000000-0000-4000-8000-0000000000e2'
export const ASSISTANT_REVIEWER_ID = '00000000-0000-4000-8000-0000000000e3'

export const CUSTOM_INSTRUCTIONS =
  "I'm a backend engineer learning Spring AI. Prefer Java 25 and Spring Boot 4 examples, keep answers concise, and point out trade-offs."

export const TUTOR_ANSWER = `Good topic. Before I explain, one question: **what do you think has to happen when a consumer disappears for two seconds and comes back?**

Here's a hint. The broker decides who owns each partition, and it needs some way to recognise a consumer it has already met.

Tell me your guess, even a rough one, and we'll build on it.`

export const COACH_ANSWER = `Let's treat this as an interview. I'll play the interviewer, and you drive.

**Question 1:** What would you ask me before you start designing? Aim for three questions, and say why each answer would change your design.

I'll give you feedback at the end on requirements, design, depth and communication.`

export const DIAGRAM_ANSWER = `A URL shortener has three parts:

\`\`\`mermaid
flowchart LR
    C[Client] --> A[API]
    A --> K[Key generator]
    A --> D[(Database)]
    A --> R[(Cache)]
\`\`\`

Reads go to the cache first, and only misses reach the database.`

/** Doesn't parse: an arrow to nowhere. The answer must still show it, as code. */
export const BROKEN_DIAGRAM_ANSWER = `Here is the flow:

\`\`\`mermaid
flowchart LR
    A[Client] -->
    B[[API
\`\`\`

The rest of the answer still shows.`

export const COACH_FEEDBACK = `## Requirements
You asked about scale and read-to-write ratio early. Ask about expiry and custom aliases too.

## Design
The design you described:

\`\`\`mermaid
flowchart LR
    U[User] --> L[Load balancer]
    L --> S[Shortener service]
    S --> C[(Cache)]
    S --> D[(Key value store)]
\`\`\`

## Depth
Good on caching. Go deeper on how keys are generated without collisions.

## Communication
Clear, and you checked in with me. Summarise before moving on.

## Next steps
Practise a rate limiter next, and time each phase.`

export const MEMORY_SAVED_ANSWER = "Got it, I'll remember that. You can change or delete it under **Settings → Personalisation**."
export const MEMORY_OFF_ANSWER = "I can't save that, because memory is turned off. You can turn it on under **Settings → Personalisation**."
export const MEMORY_TEMPORARY_ANSWER = "I can't save that here, because temporary chats never create memories. Ask me again in a normal chat."
export const MEMORY_SECRET_ANSWER =
  "I won't save that, because it looks like a password or a key. Memories go into your other chats, so they never keep one."
