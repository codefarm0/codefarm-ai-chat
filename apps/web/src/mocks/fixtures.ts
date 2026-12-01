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
