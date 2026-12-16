/**
 * Does a chat still know what was said at its start, once that no longer fits in the context window?
 * Runs the whole application with real models and its own empty database in Docker. The window is only
 * 6K, because a laptop needs minutes to read what fills 16K. All budgets are shares of the window.
 *
 *   pnpm eval:context                          # the default model
 *   pnpm eval:context qwen2.5-7b mistral       # only these, by their id in the app
 */
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const PORT = 8093
const API = `http://localhost:${PORT}/api/v1`
const MODELS = process.argv.slice(2).length > 0 ? process.argv.slice(2) : ['qwen2.5-7b']
const root = new URL('../', import.meta.url)
const scenario = JSON.parse(await readFile(new URL('evals/scenarios/context.json', root), 'utf8'))
const filler = await Promise.all(scenario.filler.map((path) => readFile(new URL(path, root), 'utf8')))
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const cookies = new Map()
async function call(method, path, body) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join('; '),
      ...(cookies.has('XSRF-TOKEN') ? { 'X-XSRF-TOKEN': cookies.get('XSRF-TOKEN') } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  for (const cookie of res.headers.getSetCookie()) {
    const [, name, value] = /^([^=]+)=([^;]*)/.exec(cookie)
    if (value) cookies.set(name, value)
    else cookies.delete(name)
  }
  const text = await res.text()
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text}`)
  return text ? JSON.parse(text) : null
}

/** Waits for an answer, and returns its text and what went into it. */
async function finish({ generationId, assistantMessageId, userMessageId }, chat) {
  let g
  do {
    await sleep(250)
    g = await call('GET', `/generations/${generationId}`)
  } while (['queued', 'running'].includes(g.status))
  if (g.status !== 'completed') throw new Error(`The answer ${g.status}: ${g.errorCode} ${g.errorDetail}`)
  const { messages } = await call('GET', `/conversations/${chat}/messages`)
  const text = messages.find((m) => m.id === assistantMessageId).content.filter((p) => p.type === 'text').map((p) => p.text).join('')
  return { text: text.trim(), g, userMessageId }
}

const layer = (g, kind) => g.contextManifest.layers.find((l) => l.kind === kind)

async function evaluate(modelId) {
  const { id: chat } = await call('POST', '/conversations', { modelId, title: `Context ${modelId}` })
  const ask = async (text) => finish(await call('POST', `/conversations/${chat}/messages`, { clientMessageId: randomUUID(), text }), chat)
  const answers = []
  let used = 0
  for (const turn of scenario.turns) {
    const text = turn === '{filler}' ? `Here is a document from another project. Reply with OK.\n\n${filler[used++ % filler.length]}` : turn
    answers.push((await ask(text)).g)
    // People read and type. That is when a summary is written.
    await sleep(1500)
  }
  // Every question is another version of the same message, so that no answer gives hints to the next.
  const results = []
  let question = null
  for (const q of scenario.questions) {
    const { text, g, userMessageId } = question
      ? await finish(await call('POST', `/messages/${question}/edit`, { clientMessageId: randomUUID(), text: q.ask }), chat)
      : await ask(q.ask)
    question = userMessageId
    answers.push(g)
    const passed = new RegExp(q.matches, 'i').test(text) && !(q.rejects && new RegExp(q.rejects, 'i').test(text))
    console.log(`  ${passed ? 'ok  ' : 'FAIL'} ${q.id}: ${text.slice(0, 100).replaceAll('\n', ' ')}`)
    results.push({ id: q.id, passed, text })
  }
  const last = answers.at(-1)
  const errors = answers.map((g) => (g.contextManifest.estimatedPromptTokens - g.usage.promptTokens) / g.usage.promptTokens)
  return {
    modelId,
    results,
    messages: layer(last, 'recent_messages').available,
    summarized: layer(last, 'summary').included,
    summaryTokens: layer(last, 'summary').tokens,
    largestPrompt: Math.max(...answers.map((g) => g.usage.promptTokens)),
    largestAllowed: last.contextManifest.contextWindow - last.contextManifest.reservedOutputTokens,
    cut: answers.filter((g) => g.truncation !== 'none').length,
    firstError: errors[0],
    lastErrors: errors.slice(-scenario.questions.length),
    estimates: answers.map((g) => ({ estimated: g.contextManifest.estimatedPromptTokens, counted: g.usage.promptTokens, summarized: layer(g, 'summary').included })),
  }
}

console.log('Starting the application with an empty database…')
const server = spawn('./gradlew', ['bootTestRun', '--console=plain'], {
  cwd: fileURLToPath(new URL('codefarm-ai-backend/', root)),
  env: { ...process.env, API_PORT: String(PORT), REAL_OLLAMA: 'true' },
  stdio: ['ignore', 'pipe', 'inherit'],
  detached: true,
})
let log = ''
server.stdout.on('data', (chunk) => (log = (log + chunk).slice(-20_000)))
const stop = () => {
  try {
    process.kill(-server.pid, 'SIGTERM')
  } catch {
    // It is gone already.
  }
}
process.on('exit', stop)
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(1))

for (let i = 0; ; i++) {
  if (server.exitCode !== null || i > 180) throw new Error(`The application didn't start:\n${log}`)
  if (await fetch(`${API}/health`).then((r) => r.ok, () => false)) break
  await sleep(1000)
}
await call('GET', '/health')
await call('POST', '/auth/register', { email: 'eval@example.com', password: randomUUID(), displayName: 'Evaluation' })

const runs = []
for (const model of MODELS) {
  console.log(`Running ${model}…`)
  runs.push(await evaluate(model))
}

const date = new Date().toISOString()
const percent = (n) => `${n > 0 ? '+' : ''}${Math.round(n * 100)}%`
const score = (r) => `${r.results.filter((x) => x.passed).length}/${r.results.length}`
const failed = runs.flatMap((r) => r.results.filter((x) => !x.passed).map((x) => `| \`${r.modelId}\` | ${x.id} | ${x.text.slice(0, 160).replaceAll('|', '\\|').replaceAll('\n', ' ⏎ ')} |`))
const report = `# Context evaluation

${date.slice(0, 16).replace('T', ' ')} UTC · one run per model · the model's normal temperature

Facts are told at the start of a long chat, one of them is corrected later, and then each fact is asked for.

| Model | Facts | Messages | In the summary | Summary | Largest prompt | Cut by Ollama | First estimate | Last estimates |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
${runs.map((r) => `| \`${r.modelId}\` | ${score(r)} | ${r.messages} | ${r.summarized} | ${r.summaryTokens} tokens | ${r.largestPrompt} of ${r.largestAllowed} | ${r.cut} | ${percent(r.firstError)} | ${percent(Math.min(...r.lastErrors))} to ${percent(Math.max(...r.lastErrors))} |`).join('\n')}

Estimates are compared with Ollama's count. Above zero is the safe side.

## Failed questions

${failed.length ? `| Model | Question | Answer |\n|---|---|---|\n${failed.join('\n')}` : 'None.'}
`
await mkdir(new URL('evals/reports/', root), { recursive: true })
const name = `evals/reports/context-${date.slice(0, 10)}`
await writeFile(new URL(`${name}.md`, root), report)
await writeFile(new URL(`${name}.json`, root), `${JSON.stringify({ date, runs }, null, 2)}\n`)
console.log(report)
process.exit(0)
