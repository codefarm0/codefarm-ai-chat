# Chat model benchmark

2026-12-15 09:16 UTC · Ollama 0.40.16 · `num_ctx` 16384 · 3 runs per check · temperature 0.2

| Model | Memory | On GPU | Load | Speed | First answer token | ~200-word answer | Tools | Quality |
|---|---:|---|---:|---:|---:|---:|---:|---:|
| `llama3.1:8b` | 6.4 GiB | all | 5.5 s | 19 tok/s | 0.08 s | 13.8 s | 9/15 | 18/18 |
| `qwen2.5:7b` | 5.2 GiB | all | 3.1 s | 20 tok/s | 0.10 s | 12.9 s | 15/15 | 17/18 |
| `mistral:latest` | 6.1 GiB | all | 3.8 s | 18 tok/s | 0.14 s | 14.1 s | 13/15 | 15/18 |
| `deepseek-r1:latest` | 6.4 GiB | all | 4.6 s | 18 tok/s | 16.52 s | 25.5 s | 6/15 | 16/18 |

Speed, first token and answer time are medians. For a reasoning model, the first answer token comes after its thinking. The first-token time is for a short prompt that Ollama has already cached, so a new or long prompt takes longer.

Other programs were running on the machine, including several Docker containers.

## Failed checks

| Model | Check | Passed | First failure |
|---|---|---|---|
| `llama3.1:8b` | no-tool-concept | 0/3 | [{"index":0,"name":"document_search","arguments":{"query":"Java record"}}] |
| `llama3.1:8b` | no-tool-thanks | 0/3 | [{"index":0,"name":"document_search","arguments":{"query":"Thanks, that was helpful!"}}] |
| `qwen2.5:7b` | arithmetic-reasoning | 2/3 | To calculate the number of workers needed, we first determine the difference in the rate of messages received and handled per second.  ⏎  ⏎ Messages received per se |
| `mistral:latest` | files | 1/3 |  To find information about consumer rebalancing in your uploaded notes, you can use the `document_search` function. Here's an example of how to use it: ⏎  ⏎ ``` ⏎ [{" |
| `mistral:latest` | arithmetic-reasoning | 0/3 |  ANSWER: 3.5 workers are needed, but since the number of workers must be a whole number, you would need 4 workers to keep up. |
| `deepseek-r1:latest` | calculator | 0/3 |  |
| `deepseek-r1:latest` | time | 0/3 |  ⏎ The current time in Tokyo (Japan Standard Time, UTC+9) is **12:00 PM**.   ⏎ This is equivalent to **03:00 UTC**. |
| `deepseek-r1:latest` | files | 0/3 |  ⏎ Consumer rebalancing refers to the process where consumers in a consumer group coordinate among themselves to evenly distribute the workload (i.e., the partiti |
| `deepseek-r1:latest` | json-only | 1/3 |  ⏎ ```json ⏎ { ⏎   "language": "Java", ⏎   "year": 1995 ⏎ } ⏎ ``` |

## Notes (written by hand)

- **`llama3.1:8b`** picks the right tool when one is needed, but also calls one when none is, even for "Thanks".
- **`deepseek-r1`** did arithmetic in its thinking until it hit the 2,048-token limit, so one answer was empty. It also invented the time in Tokyo instead of asking for it. Ollama lists it as supporting tools, but its installed template has no tools section.
- **`mistral`** worked out the right number of workers, but not in the requested format.

**Choice:** `qwen2.5:7b` as the default, and `deepseek-r1` for reasoning without tools.

## Overlong prompt

Sent about 10000 tokens to `llama3.1:8b` with `num_ctx` 4096. No error. Ollama counted 2050 tokens.
