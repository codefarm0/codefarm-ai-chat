# From File to Finding: Chunks, Embeddings and Two Kinds of Search

*Milestone 6 of Codefarm AI: upload a file, watch it being read, and ask which passage has the answer.*

**Status:** done · 2026-12-17 · [Milestone tracker](../MILESTONES.md) · ADRs [005](../adr/005-hybrid-retrieval.md), [012](../adr/012-object-storage.md)

---

## Introduction

A model can't read your files. They are too long for its window, and it has never seen them. The usual answer is retrieval: find the few passages that matter, and show the model only those.

This milestone builds the finding half. Files are stored, split, embedded and searched. No model writes an answer from them yet, and that is on purpose: if the search finds the wrong passage, no model can save the answer. So the search gets its own screen first.

---

## The pipeline

```mermaid
flowchart LR
    U["upload"] --> V["check size,<br/>type, name"] --> S[("SeaweedFS<br/>original")]
    V --> D[("Postgres<br/>document")] --> J["job"]
    S --> X["extract text,<br/>pages, headings"]
    J --> X --> C["chunks of<br/>≤ 500 tokens"] --> E["nomic-embed-text"] --> R["ready"]
    X -- "damaged, locked, scanned" --> F["failed,<br/>with a reason"]
    E -- "Ollama is down" --> F
    F -- "Retry" --> J

    classDef input fill:#FEF3C7,stroke:#D97706,color:#78350F
    classDef run fill:#DBEAFE,stroke:#2563EB,color:#1E3A8A
    classDef store fill:#EDE9FE,stroke:#7C3AED,color:#4C1D95
    classDef good fill:#DCFCE7,stroke:#16A34A,color:#14532D
    classDef bad fill:#FEE2E2,stroke:#DC2626,color:#7F1D1D
    class U,V input
    class J,X,C,E run
    class S,D store
    class R good
    class F bad
```

The upload returns at once, and the job from Milestone 3 does the rest. Three details matter:

- **The content decides, not the name.** A text file called `report.pdf` is refused.
- **Every batch of 16 chunks is saved.** After a crash, the job goes on where it stopped.
- **A long file takes turns.** After 10 seconds the job goes back in the queue, so a book doesn't hold up the title of your new chat.

---

## Cutting text without hurting it

A chunk should make sense on its own, and be about one thing. So text is cut where its author cut it: at headings, then paragraphs, lines and sentences. Code blocks stay whole if they fit. Short sections are joined, and a long section repeats its last sentences in the next chunk.

Each chunk is embedded together with its heading. "It is 8090" means nothing. "Setup > Ports: It is 8090" does.

---

## Two searches, one list

```mermaid
flowchart TD
    Q["How do I set<br/>group.instance.id?"] --> M["by meaning<br/>pgvector, top 30"]
    Q --> W["by words<br/>full text, top 30"]
    M --> R["1 / (60 + rank)<br/>from each list"]
    W --> R
    R --> P["best passages, each with<br/>file, page or heading"]

    classDef input fill:#FEF3C7,stroke:#D97706,color:#78350F
    classDef run fill:#DBEAFE,stroke:#2563EB,color:#1E3A8A
    classDef out fill:#DCFCE7,stroke:#16A34A,color:#14532D
    class Q input
    class M,W,R run
    class P out
```

Embeddings find the same idea in other words. Word search finds exact names. Their scores can't be compared, but their ranks can, so only the ranks are added up. This is called **reciprocal rank fusion**.

If Ollama is down, the word search still works, and the screen says that it is only half a search.

---

## What the real model taught us

We uploaded ten of our own milestone articles, 156 chunks, and asked eight questions. It counts as found if the right article is in the top three.

| | First try | With rare words weighted |
|---|---:|---:|
| By meaning | 6 | 6 |
| By words | 2 | 5 |
| Both | 6 | 6 |

Postgres ranked "chat" as high as "Netty", although every article says "chat". Now a word counts more the fewer passages contain it. That helped the word search, but **not the combined result**. Eight questions are a smoke test, not a score, so we stopped tuning there. Milestone 7 brings a proper evaluation.

---

## Keeping users apart

The vector index covers everybody's passages. It finds the nearest ones first and filters by user afterwards. That is safe, but it can leave you with nothing if someone else has 60 closer passages. `hnsw.iterative_scan` makes it go on until you have enough.

A test sets up exactly that case. We also removed the `user_id` filter from each search on purpose, and the tests failed each time, as they should.

---

## How to run and test

```bash
ollama pull nomic-embed-text   # once
pnpm infra:up                  # now starts SeaweedFS too; your .env still works
pnpm api:dev                   # restart it: adds the new tables by itself
pnpm dev:hybrid                # second terminal: http://localhost:5173
```

Try this:

1. Open **Documents** and drop in a Markdown file or a PDF. Watch it go from *Queued* to *Ready*.
2. Under **Try a search**, ask about it in your own words. Each passage shows why it was found, such as `Meaning #1 · Words #3`.
3. Stop Ollama and search again. Then upload a file, see it fail, start Ollama, and press **Retry**.

```bash
pnpm api:test            # 180 backend tests, one class with a real SeaweedFS; no Ollama needed
pnpm check               # 176 web unit + contract tests
pnpm e2e                 # 142 browser runs on the mock, plus 4 skipped by design
pnpm e2e:real            # 52 browser runs on Spring Boot with stand-ins for Ollama and the storage
```

### Where things live

```text
codefarm-ai-backend/src/main/java/in/codefarm/ai/
  documents/service/IngestJob          the pipeline
  documents/service/TextExtractor, Chunker
  documents/repository/PassageQuery    both searches in one query
  llm/EmbeddingGateway                 implemented in llm/ollama
  storage/ObjectStorage                implemented in storage/s3
codefarm-ai-frontend/src/features/documents/PassageSearch.tsx
```

---

## Known limits

- **Chats don't use files yet.** With `pnpm dev:hybrid`, attaching a file to a chat or adding one to a project is refused until Milestone 7. Both still work with `pnpm dev`, on the mock.
- **No scanned PDFs.** There is no text recognition, so they fail with "No text found".
- **PDF headings aren't recognized.** PDF passages have a page number instead. Tables and columns can come out jumbled.
- **Search always returns something**, even when nothing fits. Passages that share no word with the question are labelled, and a note says so when none do. [Explained: why "parrot" finds something](../explained/001-search-always-finds-something.md).
- **Word search knows English grammar only.** Other languages match whole words.
- **Files up to 25 MB**, and one is processed at a time.
- **`pnpm e2e:real` can time out on a busy machine.** Each step has 5 seconds. Under load, a first sign-up and a reload each took longer once. Keep the laptop awake, and run it again before looking for a bug.

---

## Interview takeaways

### Concepts to know

- **Embedding:** a list of numbers for a text. Similar meaning gives nearby lists.
- **Chunking:** splitting a text into passages that make sense alone.
- **HNSW:** an index that finds near neighbours quickly, but not always all of them.
- **Hybrid search:** combining meaning and words.
- **Reciprocal rank fusion:** joining ranked lists by position, not by score.
- **Object storage:** files by key, through the S3 API.

### Questions you might be asked

| Question | Short answer |
|---|---|
| Why not vector search alone? | It blurs exact names, error codes and identifiers. |
| How do you combine two scores with different scales? | Don't. Add up `1 / (60 + rank)`. |
| How do you choose a chunk size? | Small enough for one topic, large enough to stand alone. Then measure. |
| Why can a filtered vector search return too little? | The index finds neighbours first and filters later. An iterative scan goes on until there are enough. |
| How do you keep two stores in step without a shared transaction? | Store the file first and clean up on failure. Delete the row first, and the file in a job with retries. |
| What if the embedding model changes? | Each vector names its model, and everything can be rebuilt from the original. |

### Talking points

- "We gave the search its own screen, because a wrong answer from a wrong passage looks like a bad model."
- "Weighting rare words fixed the word search and didn't move the combined result. We wrote down both."
- "A search that loses its embedding model should get worse, not stop."

---

## Conclusion

Files are no longer just stored. They can be asked, and each result says where it comes from and why it was chosen.

**Next: Milestone 7, Grounded answers and projects.** Passages go into the prompt, and answers cite them.
