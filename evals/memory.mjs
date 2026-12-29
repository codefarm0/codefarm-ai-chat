/**
 * The two judgements that memory depends on, measured on their own (Milestone 10, ADR 027):
 *
 * 1. Relevance: how close nomic-embed-text puts a request and a memory, and which threshold keeps
 *    the memories that belong to it and leaves out the rest. The server uses the same prefixes
 *    and cosine similarity (OllamaEmbeddings, MemoryRepository).
 * 2. Suggestions: whether a chat model proposes something from messages worth remembering, and
 *    nothing from the others. It reads the prompt file the server uses. The rules applied after
 *    the model (grounding, secrets, duplicates) are unit tests, not part of this.
 *
 * Talks to Ollama directly and needs no database. Takes well under a minute.
 *
 *   pnpm eval:memory                    # qwen2.5:7b and llama3.1:8b
 *   pnpm eval:memory mistral:latest     # other Ollama models
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'

const OLLAMA = process.env.OLLAMA_URL ?? 'http://localhost:11434'
const named = process.argv.slice(2).filter((a) => !a.startsWith('--'))
const MODELS = named.length > 0 ? named : ['qwen2.5:7b', 'llama3.1:8b']
/** The server's default, in MemoryProperties. */
const THRESHOLD = 0.55
const THRESHOLDS = [0.5, 0.55, 0.6, 0.65]
const root = new URL('../', import.meta.url)
const scenario = JSON.parse(await readFile(new URL('evals/scenarios/memory.json', root), 'utf8'))
const prompt = (await readFile(new URL('codefarm-ai-backend/src/main/resources/prompts/memory-suggestions@v1.md', root), 'utf8')).trim()

async function post(path, body) {
  const res = await fetch(`${OLLAMA}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`)
  return res.json()
}

const embed = async (texts) => (await post('/api/embed', { model: 'nomic-embed-text', input: texts, truncate: false })).embeddings
const cosine = (a, b) => {
  let dot = 0, na = 0, nb = 0
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i]
    na += a[i] * a[i]
    nb += b[i] * b[i]
  }
  return dot / Math.sqrt(na * nb)
}

// ---------- 1. Relevance ----------
const memoryVectors = await embed(scenario.memories.map((m) => `search_document: ${m}`))
const questionVectors = await embed(scenario.questions.map((q) => `search_query: ${q.text}`))
const pairs = []
scenario.questions.forEach((q, qi) =>
  scenario.memories.forEach((m, mi) =>
    pairs.push({ question: q.text, memory: m, relevant: q.relevant.includes(mi), similarity: cosine(questionVectors[qi], memoryVectors[mi]) }),
  ),
)
const relevant = pairs.filter((p) => p.relevant)
const thresholds = THRESHOLDS.map((t) => {
  const found = relevant.filter((p) => p.similarity >= t).length
  const wrong = pairs.filter((p) => !p.relevant && p.similarity >= t).length
  return { threshold: t, recall: found / relevant.length, found, wrong, precision: found + wrong === 0 ? 1 : found / (found + wrong) }
})
const missed = relevant.filter((p) => p.similarity < THRESHOLD)
const wrongIn = pairs.filter((p) => !p.relevant && p.similarity >= THRESHOLD)

// ---------- 2. Suggestions ----------
const suggestions = []
for (const model of MODELS) {
  const started = Date.now()
  const rows = []
  for (const m of scenario.messages) {
    const reply = await post('/api/chat', {
      model,
      stream: false,
      keep_alive: '2m',
      options: { temperature: 0, num_ctx: 4096, num_predict: 120 },
      messages: [{ role: 'user', content: prompt.replace('%s', m.text) }],
    })
    const lines = reply.message.content.split('\n').filter((l) => /^\s*[-*•]\s+/.test(l)).map((l) => l.replace(/^\s*[-*•]\s+/, '').trim())
    rows.push({ message: m.text, keep: m.keep, lines, right: m.keep ? lines.length > 0 : lines.length === 0 })
  }
  suggestions.push({ model, seconds: Math.round((Date.now() - started) / 1000), right: rows.filter((r) => r.right).length, rows })
}

// ---------- Report ----------
const date = new Date().toISOString().slice(0, 10)
const pct = (x) => `${Math.round(x * 100)}%`
const md = [
  `# Memory eval, ${date}`,
  '',
  `Relevance with nomic-embed-text: ${scenario.memories.length} memories, ${scenario.questions.length} requests, ${relevant.length} pairs that belong together.`,
  '',
  '| Threshold | Found | Recall | Wrongly added | Precision |',
  '|---:|---:|---:|---:|---:|',
  ...thresholds.map((t) => `| ${t.threshold}${t.threshold === THRESHOLD ? ' (default)' : ''} | ${t.found}/${relevant.length} | ${pct(t.recall)} | ${t.wrong} of ${pairs.length - relevant.length} | ${pct(t.precision)} |`),
  '',
  `Missed at ${THRESHOLD}:`,
  ...missed.map((p) => `- ${p.similarity.toFixed(2)} “${p.question}” → “${p.memory}”`),
  '',
  `Added at ${THRESHOLD} although they don't belong:`,
  ...(wrongIn.length ? wrongIn.map((p) => `- ${p.similarity.toFixed(2)} “${p.question}” → “${p.memory}”`) : ['- none']),
  '',
  `Suggestions: ${scenario.messages.length} messages, ${scenario.messages.filter((m) => m.keep).length} with something to keep. Raw model output, before the server's rules.`,
  '',
  '| Model | Right | Time |',
  '|---|---:|---:|',
  ...suggestions.map((s) => `| ${s.model} | ${s.right}/${s.rows.length} | ${s.seconds} s |`),
  '',
  ...suggestions.flatMap((s) => [
    `## ${s.model}`,
    '',
    ...s.rows.map((r) => `- ${r.right ? '✅' : '❌'} ${r.keep ? 'keep' : 'none'}: “${r.message}” → ${r.lines.length ? r.lines.map((l) => `“${l}”`).join(', ') : 'nothing'}`),
    '',
  ]),
].join('\n')

await mkdir(new URL('evals/reports/', root), { recursive: true })
await writeFile(new URL(`evals/reports/memory-${date}.md`, root), md + '\n')
await writeFile(new URL(`evals/reports/memory-${date}.json`, root), JSON.stringify({ date, thresholds, pairs, suggestions }, null, 2) + '\n')
console.log(md)
