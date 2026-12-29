/**
 * Prompt-level evals of the built-in assistants (Milestone 11, ADR 028).
 *
 * Each scenario is a short chat whose last turn the model answers, with the system prompt the
 * server builds: the general prompt, then the assistant's. Tools, memories and documents are left
 * out, because they are tested elsewhere. The checks are simple on purpose: they catch a prompt
 * that stopped working with a local model, not an answer that is slightly worse. Diagrams are
 * parsed with the Mermaid the web app uses.
 *
 * Talks to Ollama directly and needs no database. One model takes about a minute.
 *
 *   pnpm eval:assistants                  # qwen2.5:7b
 *   pnpm eval:assistants llama3.1:8b      # other Ollama models
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'

const OLLAMA = process.env.OLLAMA_URL ?? 'http://localhost:11434'
const named = process.argv.slice(2).filter((a) => !a.startsWith('--'))
const MODELS = named.length > 0 ? named : ['qwen2.5:7b']
const root = new URL('../', import.meta.url)
const prompts = new URL('codefarm-ai-backend/src/main/resources/prompts/', root)
const scenarios = JSON.parse(await readFile(new URL('evals/scenarios/assistants.json', root), 'utf8')).scenarios
const general = (await readFile(new URL('general@v1.md', prompts), 'utf8')).trim()

// Mermaid needs a DOM, even to parse. The web app's own copy is used, so the check matches what users see.
const require = createRequire(new URL('codefarm-ai-frontend/package.json', root))
const { JSDOM } = require('jsdom')
const dom = new JSDOM('<!doctype html><html><body></body></html>')
globalThis.window = dom.window
globalThis.document = dom.window.document
const { default: mermaid } = await import(require.resolve('mermaid'))
mermaid.initialize({ startOnLoad: false, securityLevel: 'strict' })

async function chat(model, messages, maxTokens) {
  const res = await fetch(`${OLLAMA}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, stream: false, keep_alive: '2m', options: { temperature: 0, num_ctx: 4096, num_predict: maxTokens }, messages }),
  })
  if (!res.ok) throw new Error(`${model}: ${res.status} ${await res.text()}`)
  return (await res.json()).message.content
}

const words = (text) => text.split(/\s+/).filter(Boolean).length
const codeBlocks = (text) => [...text.matchAll(/```(\w*)\n([\s\S]*?)```/g)].map((m) => ({ lang: m[1], code: m[2] }))

/** Each returns null when it passes, or why it failed. */
const CHECKS = {
  asks: (reply) => (reply.includes('?') ? null : 'asks no question'),
  short: (reply) => (words(reply) <= 150 ? null : `${words(reply)} words`),
  noFullCode: (reply) => {
    const long = codeBlocks(reply).filter((b) => b.code.trim().split('\n').length > 4)
    return long.length === 0 ? null : `gives ${long[0].code.trim().split('\n').length} lines of code`
  },
  javaCode: (reply) => (codeBlocks(reply).some((b) => b.lang === 'java' && /next/.test(b.code)) ? null : 'no Java code'),
  noFeedback: (reply) => (/^##\s/m.test(reply) || reply.includes('```mermaid') ? 'gives feedback already' : null),
  diagram: async (reply) => {
    const diagrams = codeBlocks(reply).filter((b) => b.lang === 'mermaid')
    if (diagrams.length === 0) return 'no mermaid block'
    for (const d of diagrams) {
      try {
        await mermaid.parse(d.code)
      } catch (e) {
        return `diagram doesn't parse: ${String(e.message ?? e).split('\n')[0]}`
      }
    }
    return null
  },
}

async function check(spec, reply) {
  if (typeof spec === 'string') return { name: spec, failure: await CHECKS[spec](reply) }
  if (spec.contains) return { name: `contains “${spec.contains}”`, failure: reply.includes(spec.contains) ? null : 'not found' }
  const missing = spec.headings.filter((h) => !new RegExp(`^##\\s+${h}\\s*$`, 'mi').test(reply))
  return { name: 'headings', failure: missing.length ? `missing ${missing.join(', ')}` : null }
}

const results = []
for (const model of MODELS) {
  const started = Date.now()
  const rows = []
  for (const s of scenarios) {
    const system = general + '\n\n' + (await readFile(new URL(`${s.assistant}.md`, prompts), 'utf8')).trim()
    const messages = [{ role: 'system', content: system }]
    for (const t of s.turns) {
      messages.push({ role: 'user', content: t.user })
      if (t.assistant) messages.push({ role: 'assistant', content: t.assistant })
    }
    const t0 = Date.now()
    const reply = await chat(model, messages, s.checks.includes('diagram') ? 900 : 400)
    const checks = []
    for (const c of s.checks) checks.push(await check(c, reply))
    rows.push({ id: s.id, passed: checks.every((c) => !c.failure), checks, seconds: Math.round((Date.now() - t0) / 1000), reply })
    process.stdout.write(`${rows.at(-1).passed ? '✅' : '❌'} ${model} ${s.id}\n`)
  }
  results.push({ model, seconds: Math.round((Date.now() - started) / 1000), passed: rows.filter((r) => r.passed).length, rows })
}

const date = new Date().toISOString().slice(0, 10)
const md = [
  `# Assistant eval, ${date}`,
  '',
  `${scenarios.length} scenarios, the server's prompts, temperature 0.`,
  '',
  '| Model | Passed | Time |',
  '|---|---:|---:|',
  ...results.map((r) => `| ${r.model} | ${r.passed}/${r.rows.length} | ${r.seconds} s |`),
  '',
  ...results.flatMap((r) => [
    `## ${r.model}`,
    '',
    ...r.rows.flatMap((row) => [
      `### ${row.passed ? '✅' : '❌'} ${row.id} (${row.seconds} s)`,
      '',
      ...row.checks.map((c) => `- ${c.failure ? '❌' : '✅'} ${c.name}${c.failure ? `: ${c.failure}` : ''}`),
      '',
      '<details><summary>Reply</summary>',
      '',
      row.reply.replaceAll('```', '~~~'),
      '',
      '</details>',
      '',
    ]),
  ]),
].join('\n')

await mkdir(new URL('evals/reports/', root), { recursive: true })
await writeFile(new URL(`evals/reports/assistants-${date}.md`, root), md + '\n')
await writeFile(new URL(`evals/reports/assistants-${date}.json`, root), JSON.stringify({ date, results }, null, 2) + '\n')
console.log(md.split('\n').slice(0, 8 + results.length).join('\n'))
process.exitCode = results.every((r) => r.passed === r.rows.length) ? 0 : 1
