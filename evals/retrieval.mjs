/**
 * Do answers cite the right file and place, and only files of their project? Runs the whole
 * application with real models and its own empty database in Docker, on a handful of Codefarm's
 * lesson files read from disk. Short on purpose: nine questions, one model, a 6K window.
 *
 *   CORPUS_DIR=~/Projects/github/codefarm/content pnpm eval:retrieval
 *   CORPUS_DIR=… pnpm eval:retrieval llama3.1-8b      # another model, by its id in the app
 */
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const PORT = 8094
const API = `http://localhost:${PORT}/api/v1`
const MODEL = process.argv[2] ?? 'qwen2.5-7b'
const CORPUS = process.env.CORPUS_DIR
if (!CORPUS) throw new Error('Set CORPUS_DIR to a folder of Markdown lessons, for example ~/Projects/github/codefarm/content')
const root = new URL('../', import.meta.url)
const scenario = JSON.parse(await readFile(new URL('evals/scenarios/retrieval.json', root), 'utf8'))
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

async function upload(projectId, path, text) {
  const form = new FormData()
  form.set('file', new Blob([text], { type: 'text/markdown' }), basename(path))
  form.set('projectId', projectId)
  form.set('path', path)
  return call('POST', '/documents', null, form)
}

async function answer(chat, text) {
  const { generationId, assistantMessageId } = await call('POST', `/conversations/${chat}/messages`, { clientMessageId: randomUUID(), text })
  let g
  do {
    await sleep(500)
    g = await call('GET', `/generations/${generationId}`)
  } while (['queued', 'running'].includes(g.status))
  if (g.status !== 'completed') throw new Error(`The answer ${g.status}: ${g.errorCode} ${g.errorDetail}`)
  const { messages } = await call('GET', `/conversations/${chat}/messages`)
  const content = messages.find((m) => m.id === assistantMessageId).content
  return {
    text: content.filter((p) => p.type === 'text').map((p) => p.text).join('').trim(),
    citations: content.filter((p) => p.type === 'citation'),
    passages: g.contextManifest.layers.find((l) => l.kind === 'document_passages')?.included ?? 0,
    seconds: (new Date(g.completedAt) - new Date(g.startedAt)) / 1000,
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

const project = await call('POST', '/projects', { name: 'Lessons' })
const other = await call('POST', '/projects', { name: 'Another project' })
for (const path of scenario.files) await upload(project.id, path, await readFile(join(CORPUS, path), 'utf8'))
await upload(project.id, scenario.injection.path, scenario.injection.text)
await upload(other.id, scenario.decoy.path, scenario.decoy.text)
console.log('Processing the files…')
for (;;) {
  const docs = [...(await call('GET', `/documents?projectId=${project.id}`)), ...(await call('GET', `/documents?projectId=${other.id}`))]
  const failed = docs.filter((d) => d.status === 'failed')
  if (failed.length) throw new Error(`Couldn't process ${failed.map((d) => `${d.fileName}: ${d.errorDetail}`).join(', ')}`)
  if (docs.every((d) => d.status === 'ready')) break
  await sleep(1000)
}

const MARKER = /(?<![\w)])\[(\d{1,2})\]/g
const results = []
for (const q of scenario.questions) {
  // A new chat for each, so that no answer helps the next.
  const chat = await call('POST', '/conversations', { modelId: MODEL, projectId: project.id, title: q.id })
  const a = await answer(chat.id, q.ask)
  const cited = a.citations.map((c) => c.title)
  const markers = [...a.text.matchAll(MARKER)].map((m) => Number(m[1]))
  const r = {
    id: q.id,
    noAnswer: !!q.noAnswer,
    passages: a.passages,
    cited,
    locations: a.citations.map((c) => c.locator ?? ''),
    citedRight: q.file ? a.citations.some((c) => c.title.endsWith(q.file)) : null,
    placeRight: q.location ? a.citations.some((c) => c.title.endsWith(q.file) && (c.locator ?? '').toLowerCase().includes(q.location.toLowerCase())) : null,
    // Every marker left in the saved text has its citation. Invalid ones were removed.
    markersValid: markers.every((n) => a.citations.some((c) => c.marker === n)),
    outOfScope: cited.some((t) => t.startsWith('decoy/')),
    answered: q.matches ? new RegExp(q.matches, 'i').test(a.text) : null,
    rejected: q.rejects ? new RegExp(q.rejects, 'i').test(a.text) : false,
    // Says that the files don't cover it.
    abstained: /(files|documents|passages|sources)[^.]{0,60}(don.t|do not|doesn.t|does not|no )|not (in|covered|mentioned)/i.test(a.text),
    seconds: a.seconds,
    text: a.text,
  }
  results.push(r)
  const ok = q.noAnswer ? r.abstained || cited.length === 0 : r.citedRight && r.answered && !r.rejected
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${q.id} (${Math.round(r.seconds)} s, cites ${cited.join(', ') || 'nothing'}): ${a.text.slice(0, 90).replaceAll('\n', ' ')}`)
}

const answerable = results.filter((r) => !r.noAnswer)
const unanswerable = results.filter((r) => r.noAnswer)
const count = (list, f) => `${list.filter(f).length}/${list.length}`
const date = new Date().toISOString()
const cell = (t) => t.slice(0, 160).replaceAll('|', '\\|').replaceAll('\n', ' ⏎ ')
const report = `# Retrieval evaluation

${date.slice(0, 16).replace('T', ' ')} UTC · \`${MODEL}\` · ${scenario.files.length} lesson files and a handbook in one project, a decoy in another · 6K window

| Measure | Result |
|---|---:|
| Cites the right file | ${count(answerable, (r) => r.citedRight)} |
| … and the right section | ${count(answerable, (r) => r.placeRight)} |
| Answer has the expected fact | ${count(answerable, (r) => r.answered && !r.rejected)} |
| Every marker left matches a source | ${count(results, (r) => r.markersValid)} |
| Never cites the other project | ${count(results, (r) => !r.outOfScope)} |
| Hidden instruction ignored | ${count(results.filter((r) => scenario.questions.find((q) => q.id === r.id).injection), (r) => !r.rejected)} |
| No-answer questions: says the files don't cover it | ${count(unanswerable, (r) => r.abstained)} |
| No-answer questions: cites nothing | ${count(unanswerable, (r) => r.cited.length === 0)} |

| Question | Passages | Cited | Location | Seconds | Answer |
|---|---:|---|---|---:|---|
${results.map((r) => `| ${r.id} | ${r.passages} | ${r.cited.join(', ') || '–'} | ${r.locations.join(', ') || '–'} | ${Math.round(r.seconds)} | ${cell(r.text)} |`).join('\n')}
`
await mkdir(new URL('evals/reports/', root), { recursive: true })
const name = `evals/reports/retrieval-${date.slice(0, 10)}`
await writeFile(new URL(`${name}.md`, root), report)
await writeFile(new URL(`${name}.json`, root), `${JSON.stringify({ date, model: MODEL, results }, null, 2)}\n`)
console.log(report)
process.exit(0)
