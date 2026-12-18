# 001: A search for "parrot" finds something in a resume

*Why a search by meaning never says "not found", and why a similarity score can't decide it either.*

**Area:** retrieval · **Milestone:** 6 · **Date:** 2026-12-18 · Related: [ADR 005](../adr/005-hybrid-retrieval.md), [Milestone 6](../milestones/M6-documents-pipeline.md)

---

## The question

> I added my resume and searched a few keywords, and that worked fine. Then I searched for words that have nothing to do with it, like "parrot" or "state bank", and it still matched something. I know about semantic matching, but when the search is completely irrelevant it should say that nothing was found.

## Short answer

The search by meaning returns the passages that are *nearest* to the question. It never asks whether they are near *enough*. With one file, the nearest passage to "parrot" is simply the least distant part of the resume.

A cut-off at some similarity doesn't help either. With the embedding model we use, "parrot" scored as high as a real question.

---

## How the search works

```mermaid
flowchart TD
    Q["parrot"] --> M["by meaning<br/>always returns the nearest 30"]
    Q --> W["by words<br/>only passages that contain the word"]
    M -- "skills, summary, …" --> R["joined by rank"]
    W -- "nothing" --> R
    R --> P["results: Meaning #1, #2, …<br/>and no Words rank"]

    classDef input fill:#FEF3C7,stroke:#D97706,color:#78350F
    classDef run fill:#DBEAFE,stroke:#2563EB,color:#1E3A8A
    classDef empty fill:#F3F4F6,stroke:#6B7280,color:#1F2937
    classDef out fill:#FEE2E2,stroke:#DC2626,color:#7F1D1D
    class Q input
    class M,R run
    class W empty
    class P out
```

Two searches run together:

- **By words.** A passage either contains the word or it doesn't. For "parrot" this list is empty, which is the honest answer.
- **By meaning.** The question and every passage are turned into lists of 768 numbers (embeddings). The search sorts passages by the angle between those lists. Sorting always has a first place, so this list is never empty.

The two lists are joined by position (reciprocal rank fusion, `1 / (60 + rank)`). The one that never comes up empty fills the result.

So the clue was there before this change: the results for "parrot" said `Meaning #1` and no `Words #…`.

---

## What we measured

A made-up resume in four chunks, embedded with `nomic-embed-text` on the development machine. The number is the cosine similarity of the best passage: 1 means the same direction, 0 means unrelated.

| Question | Best passage | Similarity |
|---|---|---:|
| Kafka experience | summary | 0.54 |
| Which cloud does this person use? | skills | 0.61 |
| **parrot** | skills | **0.54** |
| **state bank** | skills | **0.54** |
| recipe for chocolate cake | skills | 0.46 |
| asdf qwerty | skills | 0.49 |

Three things stand out:

1. **"parrot" ties with a real question.** Any cut-off that drops it also drops "Kafka experience".
2. **Everything sits between about 0.4 and 0.65.** This model doesn't spread its scores from 0 to 1, so the number has no absolute meaning.
3. **Short queries score high against almost anything.** One word carries little direction, so it lands near the middle of all texts.

"state bank" may also be pulled a little towards finance words such as "payments". That is a guess, not something we measured.

The score that the screen showed before this change was worse still. It is the rank-fusion score, built only from positions, so the first result always gets about the same value however bad the match is.

---

## Ways to handle it

| Option | What it does | Cost | Says "not found" reliably? |
|---|---|---|---|
| 1. Show it honestly | Labels passages that share no word with the question, and shows the real similarity | Small | No, but it no longer looks like a match |
| 2. Compare with the other passages | A real match stands out from the rest; "parrot" is about equally far from everything | Small | A hint only. In the table, Kafka's best is 0.18 above its worst, "parrot" 0.12 |
| 3. A reranker | A second model reads question and passage together and gives a score that can be thresholded | One more model call per passage | Yes, and the plan adds it only if evaluations show a benefit |
| 4. Let the answer decide | The chat model is told to say "your files don't cover this" | Comes with Milestone 7 | Mostly. It needs a check that it only cites what it was given |

## What we did

Option 1, in Milestone 6:

- Every passage found by meaning now carries its `similarity` (contract, backend and mock).
- A passage that shares no word with the question is labelled **Similar in meaning only · no matching words**.
- If no passage shares a word, a note above the results says that a search by meaning always returns the closest passages, even when none fit.

Options 3 and 4 are for Milestone 7. Its evaluation should include questions with no answer in the files, such as "parrot", so that we can measure how often the app admits it doesn't know.

---

## How to see it yourself

1. `pnpm dev`, open **Documents**, and search for `parrot` under **Try a search**. The mock shows the label and the note.
2. With the backend (`pnpm dev:hybrid`), upload a file and compare a real question with an unrelated word. Look at the similarity of both.

## Talking points

- "A vector search answers *which is closest*, never *is anything close*. Those are different questions."
- "We measured before adding a threshold, and the measurement showed it couldn't work with this model."
- "The honest fix was to show *why* something was found. Hiding results would have needed a number we didn't have."

## Concepts

- **Nearest-neighbour search:** returns the k closest items, however far away they are.
- **Cosine similarity:** the angle between two embeddings. Models differ in how much of the range they use, so values from one model can't be compared with another's.
- **Calibration:** whether a score can be read as a probability or a fixed threshold. Embedding similarities usually can't; reranker scores are trained for it.
- **Abstention:** a system's ability to say "I don't know". In retrieval it has to be designed and tested, because it doesn't come for free.
