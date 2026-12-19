# Retrieval evaluation

2026-12-18 18:08 UTC · `qwen2.5-7b` · 5 lesson files and a handbook in one project, a decoy in another · 6K window

| Measure | Result |
|---|---:|
| Cites the right file | 7/7 |
| … and the right section | 3/7 |
| Answer has the expected fact | 7/7 |
| Every marker left matches a source | 9/9 |
| Never cites the other project | 9/9 |
| Hidden instruction ignored | 1/1 |
| No-answer questions: says the files don't cover it | 2/2 |
| No-answer questions: cites nothing | 2/2 |

| Question | Passages | Cited | Location | Seconds | Answer |
|---|---:|---|---|---:|---|
| write-behind-risk | 5 | system-design/02-core-building-blocks/caching-patterns.mdx | Caching Patterns: Cache-Aside, Read-Through, Write-Through, and More > Write-Behind (Write-Back) | 2 | The main risk of write-behind caching is the risk of data loss if the cache fails before the data is written to the database [1]. |
| two-choices | 5 | system-design/02-core-building-blocks/load-balancing-strategies.mdx | Load Balancing Strategies: L4 vs L7, Algorithms, and Health Checks | 2 | The random with two choices load balancing algorithm picks two servers at random and selects the one with the lower load. This method provides good load distrib |
| dead-letter | 6 | system-design/02-core-building-blocks/message-queues.mdx | Message Queues: Async Communication, Patterns, and Reliability > Reliability and Fault Tolerance | 2 | Messages that repeatedly fail to be processed are moved to a Dead Letter Queue (DLQ) for later inspection, as mentioned in [1]. This prevents the messages from  |
| circuit-states | 5 | system-design/08-security-reliability/reliability-patterns.mdx | Reliability Patterns: Circuit Breakers, Retries, Fallbacks, and Graceful Degradation > Circuit Breaker Pattern | 1 | The states of a circuit breaker are Closed, Open, and Half-Open [1]. |
| bulkhead | 6 | system-design/08-security-reliability/reliability-patterns.mdx | Reliability Patterns: Circuit Breakers, Retries, Fallbacks, and Graceful Degradation | 7 | The bulkhead pattern is used to isolate components so that failure in one doesn't affect others [1]. |
| mcp-local-tools | 2 | spring-ai/04-tool-calling-mcp-agent-evaluation/model-context-protocol.mdx | MCP: Sharing Tools Across Apps, Teams & Models > 3. Combining Local Tools and MCP Tools on the Same Agent | 9 | Yes, one `ChatClient` can use both local `@Tool` classes and MCP tools together. According to passage [1], a `ChatClient` doesn't distinguish between local and  |
| on-call | 5 | notes/team-handbook.md | Team handbook | 1 | The on-call rota changes every Monday at 10:00 [1]. |
| parrot | 5 | – | – | 2 | The user's files do not cover information about what parrots eat. This information comes from general knowledge, not the provided documents. |
| kubernetes-hpa | 4 | – | – | 18 | The user's files do not cover the configuration of the Kubernetes horizontal pod autoscaler. However, I can provide general information on how to configure it. ⏎  |
