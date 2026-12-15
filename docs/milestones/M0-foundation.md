# Laying the Foundation: A Backend That Can't Drift

*Milestone 0 of Codefarm AI: Postgres in Docker, a Spring Boot app with enforced boundaries, tests against the API contract, and a benchmark that changed our default model.*

**Status:** done · 2026-12-15 · [Milestone tracker](../MILESTONES.md) · ADRs [001](../adr/001-local-first-docker-and-native-ollama.md), [002](../adr/002-modular-monolith-with-spring-layers.md), [003](../adr/003-spring-mvc-and-virtual-threads.md), [004](../adr/004-postgres-with-spring-data-jdbc.md), [020](../adr/020-replace-the-mock-feature-by-feature.md)

---

## Introduction

After [F4](F4-personalisation.md) the web app was complete, on a mock. Now the real backend starts, and it begins with one endpoint: `GET /health`.

That sounds small. The work is in what surrounds it: rules that keep a dozen features apart, tests that stop the server and the web app from disagreeing, and a way to swap the mock out one feature at a time.

---

## The big picture

```mermaid
flowchart LR
    subgraph Host["Your Mac"]
        Web["Web app :5173"]
        MSW["MSW mock<br/>features not built yet"]
        API["Spring Boot :8090"]
        OL["Ollama :11434<br/>uses the GPU"]
    end
    subgraph Docker["Docker"]
        PG[("Postgres 18 + pgvector<br/>:5433")]
    end
    Contract[("openapi.yaml")]

    Web --> MSW
    MSW -- "real features pass through" --> API
    API --> PG
    API --> OL
    Contract -. contract tests .-> MSW
    Contract -. contract tests .-> API

    classDef ui fill:#DBEAFE,stroke:#2563EB,color:#1E3A8A
    classDef api fill:#DCFCE7,stroke:#16A34A,color:#14532D
    classDef data fill:#FEF3C7,stroke:#D97706,color:#78350F
    classDef mock fill:#EDE9FE,stroke:#7C3AED,color:#4C1D95
    class Web ui
    class MSW mock
    class API,OL api
    class PG,Contract data
```

---

## Standard Spring layers, one package per feature

Inside a feature, everything is where a Spring developer expects it:

```text
in.codefarm.ai
├── common/            error codes, error handler, request ids
├── llm/               ModelRuntime (public)
│   └── ollama/        the only code that knows about Ollama
└── health/
    ├── controller/    HTTP only
    ├── service/       the rules
    ├── repository/    SQL
    └── dto/           request and response records
```

```mermaid
flowchart TB
    C["controller"] --> S["service"] --> R["repository"] --> DB[("Postgres")]
    S --> P["llm.ModelRuntime<br/>public interface"]
    P -. implemented by .-> O["llm.ollama<br/>private"]
    C -. "refused by ArchUnit" .-x R
    S -. "refused by Spring Modulith" .-x O

    classDef layer fill:#DBEAFE,stroke:#2563EB,color:#1E3A8A
    classDef public fill:#DCFCE7,stroke:#16A34A,color:#14532D
    classDef private fill:#FEE2E2,stroke:#DC2626,color:#7F1D1D
    classDef data fill:#FEF3C7,stroke:#D97706,color:#78350F
    class C,S,R layer
    class P public
    class O private
    class DB data
```

A diagram doesn't stop anyone at the end of a long day, so tests do. A test that has never failed proves little, so we broke the code on purpose: a controller that used a repository, a feature that reached into `llm.ollama`, and an endpoint missing from the contract. Each one failed its own test.

---

## One contract, two sides

The same `openapi.yaml` that generates the web app's types now checks the server:

| Test | What it catches |
|---|---|
| Every endpoint is in the contract | A path or method nobody agreed on |
| Error codes are equal | An error the web app doesn't know |
| Each response fits its schema | A renamed field, a missing value, a wrong format |

Errors share one shape, with a stable `code`. An unexpected failure is logged in full, and the client is told only "Something went wrong".

---

## Replacing the mock bit by bit

`VITE_API_REAL=system` sends health checks to Spring Boot while the mock answers everything else. Features are groups with dependencies: real chats with mock sign-in would refer to users the other side has never heard of. A wrong list stops the app and says why: `"chat" also needs auth`.

---

## The benchmark that changed the plan

Four installed models, the same rules for each, three runs per check:

| Model | Speed | Memory | Tool checks | Quality checks |
|---|---:|---:|---:|---:|
| **`qwen2.5:7b`** | 20 tok/s | 5.2 GiB | **15/15** | 17/18 |
| `mistral` | 18 tok/s | 6.1 GiB | 13/15 | 15/18 |
| `llama3.1:8b` | 19 tok/s | 6.4 GiB | 9/15 | 18/18 |
| `deepseek-r1` | 18 tok/s | 6.4 GiB | 6/15 | 16/18 |

Speed barely separates them. Tools do. `llama3.1:8b`, our planned default, answers "Thanks, that was helpful!" by searching your files. `deepseek-r1` made up the time in Tokyo instead of asking the clock tool.

So `qwen2.5:7b` becomes the default, and `deepseek-r1` stays for reasoning, without tools. The [full report](../../evals/reports/chat-models-2026-12-15.md) lists every failure.

It also re-checked an old finding: Ollama still cuts a long prompt without an error. About 10,000 tokens went in, and 2,050 were read.

---

## How to run and test

You need Node 22+, pnpm 10, Docker, JDK 25 and Ollama.

```bash
cp .env.example .env
pnpm install
pnpm infra:up            # Postgres on :5433
pnpm api:dev             # Spring Boot on :8090, leave it running
pnpm dev:hybrid          # second terminal: http://localhost:5173
```

Try this:

1. `curl localhost:8090/api/v1/health` shows both components up.
2. Run `pnpm infra:down` and repeat. After three seconds the answer is `down`, not an error. `pnpm infra:up` brings it back without restarting the API.
3. Quit Ollama. Within about 10 seconds the sidebar says *Ollama not running*.
4. Open the flask button in the app. It says *Served by Spring Boot: system*.
5. `curl -i localhost:8090/api/v1/nope` shows the error format and the `X-Request-Id` header.

```bash
pnpm api:test            # 24 backend tests, with a real Postgres in Docker
pnpm check               # 166 web unit + contract tests
pnpm e2e                 # 140 browser runs on the mock, plus 4 skipped by design
pnpm benchmark           # took about 26 minutes here
```

### Where things live

```text
infrastructure/local/compose.yaml                  Postgres, and the Ollama reachability check
codefarm-ai-backend/src/main/java/in/codefarm/ai/  the application
codefarm-ai-backend/src/test/…/ArchitectureTest    module and layer rules
codefarm-ai-backend/src/test/…/contract/           the contract, and the tests against it
codefarm-ai-frontend/src/mocks/realFeatures.ts     which features can be real, and what they need
evals/                                             benchmark, scenarios, reports
```

---

## Known limits

- **There is one endpoint.** Accounts and chats come in Milestone 1.
- **No sign-in or CSRF protection yet.** The API listens on `127.0.0.1` only, and has nothing to protect so far.
- **The health check needs a running database at startup.** Without one, Flyway stops the application.
- **The mock still lists `llama3.1:8b` as the default model.** The real catalog, with `qwen2.5:7b`, is seeded in Milestone 1.
- **The benchmark is small:** 11 checks, three runs each. It can rule a model out, but not prove one is good. Other programs were running at the time.
- **Spring Boot 4.2 and Spring AI 2.1 are out.** We stay on 4.1, as planned, and decide about upgrading in Milestone 2 when Spring AI arrives.
- **No continuous integration yet.** All checks run locally.

---

## Interview takeaways

### Concepts to know

- **Modular monolith:** one deployment, with boundaries that tests enforce.
- **Package by feature:** code that changes together lives together, and the layers stay familiar.
- **Contract testing:** client and server are each checked against one written agreement.
- **Virtual threads:** blocking code that scales, as long as something else limits the load.
- **Strangler pattern:** replace a system piece by piece behind a stable interface. Here the old system is a mock.
- **Degraded, not down:** saved chats still work without the model.

### Questions you might be asked

| Question | Short answer |
|---|---|
| Why not microservices? | One user and one machine. Modules give the boundaries without network calls, and can be split later. |
| How do you stop a monolith turning to mud? | Make boundaries a failing test: private sub-packages, no cycles, one direction between layers. |
| Why Spring Data JDBC over JPA? | The hard queries are recursive, vector and locking SQL anyway. JDBC runs what you wrote, when you call it. |
| Do virtual threads make everything faster? | No. They make waiting cheap. The database and the GPU still need limits. |
| Why Testcontainers rather than H2? | pgvector, `SKIP LOCKED` and full-text search don't exist in H2. Passing there would prove nothing. |
| How did you choose the model? | Rule-based checks on our own tasks. Speed was equal, tool calling wasn't. |

### Talking points

- "I broke each rule on purpose to see its test fail."
- "Our planned default model searched the user's files when they said thanks. Twenty-six minutes of benchmarking saved a lot of debugging."
- "The finished UI showed that the plan had streaming one milestone too late."

---

## Conclusion

The backend has one endpoint and a lot of certainty around it. Boundaries, contract, schema and errors are all checked by tests, and the web app can already use the real server.

**Next: Milestone 1, Accounts and conversations.** Sign-in, chats stored as a message tree, and a stubbed reply that streams through the real pipeline.
