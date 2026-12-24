/**
 * Does a local model use tools well? It should pick the right one, or none, fill in valid
 * arguments, and accept a "no". Runs the whole application with real models and its own empty
 * database in Docker. Short on purpose: eight questions per model.
 *
 *   pnpm eval:tools                           # qwen2.5-7b and llama3.1-8b
 *   pnpm eval:tools mistral                   # others, by their id in the app
 */
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const PORT = 8095
const API = `http://localhost:${PORT}/api/v1`
const MODELS = process.argv.slice(2).length > 0 ? process.argv.slice(2) : ['qwen2.5-7b', 'llama3.1-8b']
const root = new URL('../', import.meta.url)
const scenario = JSON.parse(await readFile(new URL('evals/scenarios/tools.json', root), 'utf8'))
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const cookies = new Map()
async function call(method, path, body, form) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      ...(form ? {} : { 'Content-Type': 'application/json' }),
      Cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join('; '),
      ...(cookies.has('XSRF-TOKEN') ? { 'X-XSRF-TOKEN': cookies.get('XSRF-TOKEN') } : {}),
    },
    ...(form ? { body: form } : body ? { body: JSON.stringify(body) } : {}),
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

/** Asks in a new chat; rejects an approval if one comes. */
async function ask(modelId, q) {
  const { id: chat } = await call('POST', '/conversations', { modelId, title: q.id })
  const { generationId, assistantMessageId } = await call('POST', `/conversations/${chat}/messages`, { clientMessageId: randomUUID(), text: q.ask })
  const message = async () => (await call('GET', `/conversations/${chat}/messages`)).messages.find((m) => m.id === assistantMessageId)
  let g
  let asked = false
  do {
    await sleep(500)
    g = await call('GET', `/generations/${generationId}`)
    if (g.status === 'awaiting_approval' && !asked) {
      asked = true
      const waiting = (await message()).content.find((p) => p.type === 'tool_call' && p.status === 'awaiting_approval')
      await call('POST', `/tool-executions/${waiting.executionId}/reject`)
    }
  } while (['queued', 'running', 'awaiting_approval'].includes(g.status))
  if (g.status !== 'completed') throw new Error(`The answer ${g.status}: ${g.errorCode} ${g.errorDetail}`)
  const content = (await message()).content
  return {
    text: content.filter((p) => p.type === 'text').map((p) => p.text).join('').trim(),
    calls: content.filter((p) => p.type === 'tool_call'),
    approvalAsked: asked,
    finishReason: g.finishReason,
    seconds: (new Date(g.completedAt) - new Date(g.startedAt)) / 1000,
  }
}

async function evaluate(modelId) {
  const results = []
  for (const q of scenario.questions) {
    const a = await ask(modelId, q)
    const used = [...new Set(a.calls.map((c) => c.name))]
    const expected = new Set(q.tools)
    const rightTool = used.length === 0 ? expected.size === 0 || expected.has('') : used.every((t) => expected.has(t))
    const r = {
      id: q.id,
      used,
      rightTool,
      // Refused by the server: an unknown tool or arguments that don't fit.
      refused: a.calls.filter((c) => c.status === 'failed' && /no tool called|don't fit/.test(c.summary ?? '')).length,
      calls: a.calls.length,
      answered: q.matches ? new RegExp(q.matches, 'i').test(a.text) : null,
      // After a "no", the model should not ask again.
      acceptedNo: q.reject ? a.calls.filter((c) => c.name === 'save_note').length === 1 && a.text.length > 0 : null,
      finishReason: a.finishReason,
      seconds: a.seconds,
      text: a.text,
    }
    results.push(r)
    const ok = r.rightTool && r.answered !== false && r.acceptedNo !== false
    console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${q.id} (${Math.round(r.seconds)} s, tools: ${used.join(', ') || 'none'}): ${a.text.slice(0, 80).replaceAll('\n', ' ')}`)
  }
  return { modelId, results }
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
const form = new FormData()
form.set('file', new Blob([scenario.file.text], { type: 'text/markdown' }), scenario.file.path)
await call('POST', '/documents', null, form)
while ((await call('GET', '/documents')).some((d) => d.status !== 'ready')) await sleep(1000)

const runs = []
for (const model of MODELS) {
  console.log(`Running ${model}…`)
  runs.push(await evaluate(model))
}

const date = new Date().toISOString()
const count = (list, f) => `${list.filter(f).length}/${list.length}`
const cell = (t) => t.slice(0, 140).replaceAll('|', '\\|').replaceAll('\n', ' ⏎ ')
const report = `# Tool evaluation

${date.slice(0, 16).replace('T', ' ')} UTC · one run per model · each question in a new chat · the approval is always rejected

| Model | Right tool or none | Expected answer | Refused calls | Accepts a "no" | Seconds, median |
|---|---:|---:|---:|---:|---:|
${runs
  .map((r) => {
    const s = r.results.map((x) => x.seconds).sort((a, b) => a - b)
    return `| \`${r.modelId}\` | ${count(r.results, (x) => x.rightTool)} | ${count(r.results.filter((x) => x.answered !== null), (x) => x.answered)} | ${r.results.reduce((n, x) => n + x.refused, 0)} | ${count(r.results.filter((x) => x.acceptedNo !== null), (x) => x.acceptedNo)} | ${Math.round(s[Math.floor(s.length / 2)])} |`
  })
  .join('\n')}

"Refused calls" are calls the server turned down: a tool that doesn't exist, or arguments that don't fit its schema. The model is told why and may try again.

${runs.map((r) => `## \`${r.modelId}\`

| Question | Tools used | Seconds | Answer |
|---|---|---:|---|
${r.results.map((x) => `| ${x.id} | ${x.used.join(', ') || '–'}${x.refused ? ` (${x.refused} refused)` : ''} | ${Math.round(x.seconds)} | ${cell(x.text)} |`).join('\n')}`).join('\n\n')}
`
await mkdir(new URL('evals/reports/', root), { recursive: true })
const name = `evals/reports/tools-${date.slice(0, 10)}`
await writeFile(new URL(`${name}.md`, root), report)
await writeFile(new URL(`${name}.json`, root), `${JSON.stringify({ date, runs }, null, 2)}\n`)
console.log(report)
process.exit(0)
