/**
 * Compares the installed chat models: speed, memory, tool calling and simple quality checks.
 * Every check is a rule, not an opinion, so two runs can be compared.
 *
 *   pnpm benchmark                         # the default models
 *   pnpm benchmark llama3.1:8b mistral     # only these
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'

const BASE = process.env.OLLAMA_BASE_URL ?? 'http://localhost:11434'
const NUM_CTX = 16_384
const REPEATS = 3
const MODELS = process.argv.slice(2).length > 0 ? process.argv.slice(2) : ['llama3.1:8b', 'qwen2.5:7b', 'mistral:latest', 'deepseek-r1:latest']
const here = (path) => new URL(path, import.meta.url)
const cases = JSON.parse(await readFile(here('./scenarios/chat-models.json'), 'utf8'))

async function post(path, body) {
  const res = await fetch(`${BASE}${path}`, { method: 'POST', body: JSON.stringify(body) })
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`)
  return res
}

/** One streamed chat, with the times the user would feel. */
async function chat(model, messages, { tools, seed = 1, numCtx = NUM_CTX, maxTokens = 2048 } = {}) {
  const started = performance.now()
  const res = await post('/api/chat', {
    model,
    messages,
    ...(tools ? { tools } : {}),
    keep_alive: '10m',
    options: { num_ctx: numCtx, temperature: 0.2, seed, num_predict: maxTokens },
  })
  const out = { content: '', thinking: '', toolCalls: [], firstContentMs: null }
  let buffer = ''
  const decoder = new TextDecoder()
  for await (const bytes of res.body) {
    buffer += decoder.decode(bytes, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop()
    for (const line of lines.filter(Boolean)) {
      const chunk = JSON.parse(line)
      if (chunk.error) throw new Error(chunk.error)
      const m = chunk.message ?? {}
      if (out.firstContentMs === null && (m.content || m.tool_calls)) out.firstContentMs = performance.now() - started
      out.content += m.content ?? ''
      out.thinking += m.thinking ?? ''
      out.toolCalls.push(...(m.tool_calls ?? []))
      if (chunk.done) out.stats = chunk
    }
  }
  out.totalMs = performance.now() - started
  return out
}

const system = { role: 'system', content: cases.system }
const unload = (model) => post('/api/generate', { model, keep_alive: 0 }).then((r) => r.text())

function toolPassed({ expect }, { toolCalls }) {
  if (expect === null) return toolCalls.length === 0
  if (toolCalls.length !== 1) return false
  const { name, arguments: args } = toolCalls[0].function
  return name === expect.name && new RegExp(expect.matches, 'i').test(String(args?.[expect.argument] ?? ''))
}

function qualityPassed(c, text) {
  const answer = text.trim()
  if (c.json) {
    try {
      const value = JSON.parse(answer)
      return Object.entries(c.json).every(([k, pattern]) => new RegExp(`^${pattern}$`, 'i').test(String(value[k])))
    } catch {
      return false
    }
  }
  return new RegExp(c.matches).test(answer) && !(c.rejects && new RegExp(c.rejects).test(answer))
}

async function runCases(list, run) {
  const results = []
  for (const c of list) {
    let passed = 0
    const failures = []
    for (let seed = 1; seed <= REPEATS; seed++) {
      const { ok, shown } = await run(c, seed)
      if (ok) passed++
      else failures.push(shown.slice(0, 160))
    }
    results.push({ id: c.id, passed, of: REPEATS, failures })
  }
  return results
}

const median = (values) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)]
const tokensPerSecond = (s) => s.eval_count / (s.eval_duration / 1e9)

async function benchmark(model) {
  await unload(model)
  const cold = await chat(model, [{ role: 'user', content: 'Hi' }], { maxTokens: 1 })
  const loaded = (await (await fetch(`${BASE}/api/ps`)).json()).models.find((m) => m.model === model || m.name === model)

  const runs = []
  for (let seed = 1; seed <= REPEATS; seed++) runs.push(await chat(model, [system, { role: 'user', content: cases.speedPrompt }], { seed }))

  const tools = await runCases(cases.toolCases, async (c, seed) => {
    const r = await chat(model, [system, { role: 'user', content: c.prompt }], { tools: cases.tools, seed })
    return { ok: toolPassed(c, r), shown: r.toolCalls.length ? JSON.stringify(r.toolCalls.map((t) => t.function)) : r.content }
  })
  const quality = await runCases(cases.qualityCases, async (c, seed) => {
    const r = await chat(model, [system, ...c.messages], { seed })
    return { ok: qualityPassed(c, r.content), shown: r.content }
  })
  await unload(model)
  return {
    model,
    memoryGiB: loaded.size / 2 ** 30,
    onGpu: loaded.size_vram === loaded.size,
    contextLength: loaded.context_length,
    loadSeconds: cold.stats.load_duration / 1e9,
    tokensPerSecond: median(runs.map((r) => tokensPerSecond(r.stats))),
    firstAnswerTokenMs: median(runs.map((r) => r.firstContentMs)),
    fullAnswerSeconds: median(runs.map((r) => r.totalMs)) / 1000,
    tools,
    quality,
  }
}

/** Does this Ollama still cut a long prompt without an error? The context engine relies on knowing. */
async function checkTruncation(model) {
  const numCtx = 4096
  const prompt = 'Kafka rebalancing notes. '.repeat(2000)
  try {
    const r = await chat(model, [{ role: 'user', content: prompt }], { numCtx, maxTokens: 1 })
    return { numCtx, roughTokensSent: Math.round(prompt.length / 5), tokensCounted: r.stats.prompt_eval_count, error: null }
  } catch (e) {
    return { numCtx, roughTokensSent: Math.round(prompt.length / 5), tokensCounted: null, error: String(e.message).slice(0, 200) }
  } finally {
    await unload(model)
  }
}

const { version } = await (await fetch(`${BASE}/api/version`)).json()
const results = []
for (const model of MODELS) {
  console.log(`Running ${model}…`)
  results.push(await benchmark(model))
}
const truncation = await checkTruncation(MODELS[0])

const score = (list) => `${list.reduce((n, c) => n + c.passed, 0)}/${list.reduce((n, c) => n + c.of, 0)}`
const failures = results.flatMap((r) => [...r.tools, ...r.quality].filter((c) => c.passed < c.of).map((c) => `| \`${r.model}\` | ${c.id} | ${c.passed}/${c.of} | ${c.failures[0].replaceAll('|', '\\|').replaceAll('\n', ' ⏎ ')} |`))
const date = new Date().toISOString()
const report = `# Chat model benchmark

${date.slice(0, 16).replace('T', ' ')} UTC · Ollama ${version} · \`num_ctx\` ${NUM_CTX} · ${REPEATS} runs per check · temperature 0.2

| Model | Memory | On GPU | Load | Speed | First answer token | ~200-word answer | Tools | Quality |
|---|---:|---|---:|---:|---:|---:|---:|---:|
${results.map((r) => `| \`${r.model}\` | ${r.memoryGiB.toFixed(1)} GiB | ${r.onGpu ? 'all' : 'partly'} | ${r.loadSeconds.toFixed(1)} s | ${r.tokensPerSecond.toFixed(0)} tok/s | ${(r.firstAnswerTokenMs / 1000).toFixed(2)} s | ${r.fullAnswerSeconds.toFixed(1)} s | ${score(r.tools)} | ${score(r.quality)} |`).join('\n')}

Speed, first token and answer time are medians. For a reasoning model, the first answer token comes after its thinking. The first-token time is for a short prompt that Ollama has already cached, so a new or long prompt takes longer.

## Failed checks

${failures.length ? `| Model | Check | Passed | First failure |\n|---|---|---|---|\n${failures.join('\n')}` : 'None.'}

## Overlong prompt

Sent about ${truncation.roughTokensSent} tokens to \`${MODELS[0]}\` with \`num_ctx\` ${truncation.numCtx}. ${truncation.error ? `Ollama refused: ${truncation.error}` : `No error. Ollama counted ${truncation.tokensCounted} tokens.`}
`
await mkdir(here('./reports/'), { recursive: true })
const name = `chat-models-${date.slice(0, 10)}`
await writeFile(here(`./reports/${name}.md`), report)
await writeFile(here(`./reports/${name}.json`), `${JSON.stringify({ date, ollama: version, numCtx: NUM_CTX, results, truncation }, null, 2)}\n`)
console.log(report)
