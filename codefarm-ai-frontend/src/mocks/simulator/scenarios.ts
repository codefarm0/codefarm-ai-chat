/**
 * Scripted generations. Each one reproduces a case the real backend can produce,
 * so the UI is built against hard cases, not just the happy path.
 */
import {
  APPROVAL_ANSWER_APPROVED,
  APPROVAL_ANSWER_EXPIRED,
  APPROVAL_ANSWER_REJECTED,
  attachmentAnswer,
  ASSISTANT_COACH_ID,
  ASSISTANT_TUTOR_ID,
  ATTACHMENT_SNIPPET,
  COACH_ANSWER,
  MEMORY_OFF_ANSWER,
  MEMORY_SAVED_ANSWER,
  BROKEN_DIAGRAM_ANSWER,
  COACH_FEEDBACK,
  DIAGRAM_ANSWER,
  MEMORY_SECRET_ANSWER,
  MEMORY_TEMPORARY_ANSWER,
  TUTOR_ANSWER,
  DOCUMENT_CITATIONS,
  DOCUMENTS_ANSWER,
  STREAM_ANSWER,
  STREAM_REASONING,
  TOOL_FAILED_ANSWER,
  TOOLS_ANSWER,
} from '../fixtures'
import type { ToolName } from '@/api/types'
import { rememberRequest } from '../memory'
import type { ScenarioId } from '../settings'
import type { Scenario, ScenarioContext } from './engine'

const words = (text: string) => (text.match(/\S+/g) ?? []).length
const approxTokens = (text: string) => Math.round(words(text) * 1.3)

function started(ctx: ScenarioContext) {
  ctx.emit('generation_started', {
    generationId: ctx.generationId,
    modelId: ctx.modelId,
    contextWindow: ctx.contextWindow,
    estimatedPromptTokens: ctx.estimatedPromptTokens,
  })
}

/** The real count is close to the estimate, unless Ollama cut the prompt. */
function usage(ctx: ScenarioContext, text: string, startedAt: number, firstTokenMs = 620, promptTokens = Math.round(ctx.estimatedPromptTokens * 1.01)) {
  const completionTokens = approxTokens(text)
  const totalDurationMs = Math.max(Date.now() - startedAt, 1)
  ctx.emit('usage', {
    promptTokens,
    completionTokens,
    estimatedPromptTokens: ctx.estimatedPromptTokens,
    timeToFirstTokenMs: firstTokenMs,
    totalDurationMs,
    tokensPerSecond: Math.round((completionTokens / (totalDurationMs / 1000)) * 10) / 10,
  })
}

async function answer(ctx: ScenarioContext, text: string, opts: { firstTokenMs?: number } = {}) {
  const t0 = Date.now()
  started(ctx)
  await ctx.sleep(opts.firstTokenMs ?? 600)
  await ctx.streamText('content', text)
  usage(ctx, text, t0, opts.firstTokenMs)
}

/** Cites each attached file. The mock can't read them, and the answer says so. */
const attached: Scenario = async (ctx) => {
  const t0 = Date.now()
  started(ctx)
  await ctx.sleep(600)
  ctx.attachments.forEach((f, i) =>
    ctx.emit('citation', { marker: i + 1, sourceType: 'document', sourceId: f.documentId, title: f.fileName, snippet: ATTACHMENT_SNIPPET }),
  )
  const text = attachmentAnswer(ctx.attachments.map((f) => f.fileName))
  await ctx.streamText('content', text)
  usage(ctx, text, t0)
}

/** "Remember that..." saves at once, and the user sees it happen as a tool card. */
function rememberScenario(content: string): Scenario {
  return async (ctx) => {
    const t0 = Date.now()
    started(ctx)
    await ctx.sleep(500)
    const executionId = ctx.newId()
    const outcome = ctx.remember(content)
    if (outcome === 'saved') {
      ctx.emit('tool_call_requested', { executionId, name: 'save_memory', arguments: { content } })
      ctx.emit('tool_call_started', { executionId, name: 'save_memory' })
      ctx.emit('tool_call_completed', { executionId, name: 'save_memory', status: 'succeeded', durationMs: 40 })
    }
    const text = { saved: MEMORY_SAVED_ANSWER, off: MEMORY_OFF_ANSWER, temporary: MEMORY_TEMPORARY_ANSWER, secret: MEMORY_SECRET_ANSWER }[outcome]
    await ctx.streamText('content', text)
    usage(ctx, text, t0, 500)
  }
}

const ASSISTANT_ANSWERS: Record<string, string> = { [ASSISTANT_TUTOR_ID]: TUTOR_ANSWER, [ASSISTANT_COACH_ID]: COACH_ANSWER }

/** An ordinary answer, shaped by what was sent and which assistant is answering. */
const normal: Scenario = (ctx) => {
  const memory = rememberRequest(ctx.requestText)
  if (memory) return rememberScenario(memory)(ctx)
  if (ctx.attachments.length > 0) return attached(ctx)
  // The coach gives its feedback, with a diagram, when asked for it.
  if (ctx.assistantId === ASSISTANT_COACH_ID && /feedback|I'm done/i.test(ctx.requestText)) return answer(ctx, COACH_FEEDBACK)
  return answer(ctx, ASSISTANT_ANSWERS[ctx.assistantId ?? ''] ?? STREAM_ANSWER)
}

/** The server never offers a tool outside the assistant's policy, so the model just answers. */
const needs =
  (tool: ToolName, scenario: Scenario): Scenario =>
  (ctx) =>
    ctx.canUse(tool) ? scenario(ctx) : normal(ctx)

const reasoning: Scenario = async (ctx) => {
  const t0 = Date.now()
  started(ctx)
  await ctx.sleep(400)
  await ctx.streamText('thinking', STREAM_REASONING, { msPerChunk: 30 })
  await ctx.sleep(300)
  await ctx.streamText('content', STREAM_ANSWER)
  usage(ctx, STREAM_REASONING + STREAM_ANSWER, t0, 400)
}

const queued: Scenario = async (ctx) => {
  ctx.emit('generation_queued', { generationId: ctx.generationId, position: 1 })
  await ctx.sleep(3000)
  ctx.emit('generation_queued', { generationId: ctx.generationId, position: 0 })
  await ctx.sleep(300)
  await answer(ctx, STREAM_ANSWER)
}

const slowFirstToken: Scenario = (ctx) => answer(ctx, STREAM_ANSWER, { firstTokenMs: 5000 })

const WEB_RESULTS = [
  { title: 'Kafka documentation: consumer configs', url: 'https://kafka.apache.org/documentation/#consumerconfigs' },
  { title: 'KIP-429: Kafka Consumer Incremental Rebalance Protocol', url: 'https://cwiki.apache.org/confluence/display/KAFKA/KIP-429' },
  { title: 'Incremental cooperative rebalancing', url: 'https://www.confluent.io/blog/incremental-cooperative-rebalancing-in-kafka/' },
]

/** Passages come from the context builder, so there is no tool call: only citations. */
const documents: Scenario = async (ctx) => {
  const t0 = Date.now()
  started(ctx)
  await ctx.sleep(600)
  for (const c of DOCUMENT_CITATIONS) ctx.emit('citation', c)
  await ctx.streamText('content', DOCUMENTS_ANSWER)
  usage(ctx, DOCUMENTS_ANSWER, t0, 600)
}

const toolFailed: Scenario = async (ctx) => {
  const t0 = Date.now()
  started(ctx)
  await ctx.sleep(500)
  const executionId = ctx.newId()
  const name = 'read_page'
  ctx.emit('tool_call_requested', { executionId, name, arguments: { url: 'http://192.168.1.20/wiki/kafka' } })
  ctx.emit('tool_call_started', { executionId, name })
  await ctx.sleep(500)
  ctx.emit('tool_call_completed', { executionId, name, status: 'failed', durationMs: 12, summary: 'Private addresses are blocked' })
  await ctx.sleep(300)
  await ctx.streamText('content', TOOL_FAILED_ANSWER)
  usage(ctx, TOOL_FAILED_ANSWER, t0, 500)
}

/** Ollama drops the start of a prompt that doesn't fit, and only the token count shows it. */
const truncated: Scenario = async (ctx) => {
  const t0 = Date.now()
  started(ctx)
  await ctx.sleep(600)
  await ctx.streamText('content', STREAM_ANSWER)
  usage(ctx, STREAM_ANSWER, t0, 600, ctx.contextWindow / 2)
}

const tools: Scenario = async (ctx) => {
  const t0 = Date.now()
  started(ctx)
  await ctx.sleep(500)

  const search = ctx.newId()
  ctx.emit('tool_call_requested', { executionId: search, name: 'web_search', arguments: { query: 'kafka cooperative sticky assignor' } })
  ctx.emit('tool_call_started', { executionId: search, name: 'web_search' })
  await ctx.sleep(1200)
  ctx.emit('tool_call_completed', { executionId: search, name: 'web_search', status: 'succeeded', durationMs: 1180, summary: '3 results', results: WEB_RESULTS })

  const read = ctx.newId()
  ctx.emit('tool_call_requested', { executionId: read, name: 'read_page', arguments: { url: 'https://kafka.apache.org/documentation/#consumerconfigs' } })
  ctx.emit('tool_call_started', { executionId: read, name: 'read_page' })
  await ctx.sleep(900)
  ctx.emit('tool_call_completed', { executionId: read, name: 'read_page', status: 'succeeded', durationMs: 870, summary: 'Read 2,140 words' })

  ctx.emit('citation', {
    marker: 1,
    sourceType: 'web',
    sourceId: 'https://kafka.apache.org/documentation/#consumerconfigs',
    title: 'Kafka documentation: consumer configs',
    url: 'https://kafka.apache.org/documentation/#consumerconfigs',
    snippet: 'partition.assignment.strategy: a list of class names or class types, ordered by preference…',
  })
  ctx.emit('citation', {
    marker: 2,
    sourceType: 'web',
    sourceId: 'https://cwiki.apache.org/confluence/display/KAFKA/KIP-429',
    title: 'KIP-429: Kafka Consumer Incremental Rebalance Protocol',
    url: 'https://cwiki.apache.org/confluence/display/KAFKA/KIP-429',
    snippet: 'Incremental cooperative rebalancing revokes only the partitions that need to migrate…',
  })
  await ctx.sleep(300)
  await ctx.streamText('content', TOOLS_ANSWER)
  usage(ctx, TOOLS_ANSWER, t0, 500)
}

/** Approval wait. Exported with a configurable timeout so tests can exercise expiry. */
export function approvalScenario(timeoutMs = 5 * 60_000): Scenario {
  return async (ctx) => {
    const t0 = Date.now()
    started(ctx)
    await ctx.sleep(500)
    const executionId = ctx.newId()
    const args = { title: 'Kafka rebalancing checklist', content: 'Cooperative sticky assignor, static membership, poll sizing.' }
    ctx.emit('tool_call_requested', { executionId, name: 'save_note', arguments: args })
    ctx.emit('tool_approval_required', {
      executionId,
      name: 'save_note',
      arguments: args,
      reason: 'Saves a note to your workspace',
      expiresAt: new Date(Date.now() + timeoutMs).toISOString(),
    })

    const { decision, arguments: edited } = await ctx.waitForDecision(executionId, timeoutMs)
    let text: string
    if (decision === 'approved') {
      ctx.emit('tool_call_started', { executionId, name: 'save_note', ...(edited ? { arguments: edited } : {}) })
      await ctx.sleep(600)
      ctx.emit('tool_call_completed', { executionId, name: 'save_note', status: 'succeeded', durationMs: 580, summary: 'Note saved' })
      text = edited?.title ? APPROVAL_ANSWER_APPROVED.replace(args.title, String(edited.title)) : APPROVAL_ANSWER_APPROVED
    } else {
      ctx.emit('tool_call_completed', { executionId, name: 'save_note', status: decision, durationMs: 0 })
      text = decision === 'rejected' ? APPROVAL_ANSWER_REJECTED : APPROVAL_ANSWER_EXPIRED
    }
    await ctx.sleep(300)
    await ctx.streamText('content', text)
    usage(ctx, text, t0, 500)
  }
}

const dropConnection: Scenario = async (ctx) => {
  const t0 = Date.now()
  started(ctx)
  await ctx.sleep(500)
  const total = words(STREAM_ANSWER)
  const cut = Math.floor(total * 0.35)
  const chunks = STREAM_ANSWER.match(/\s*\S+\s*/g) ?? []
  await ctx.streamText('content', chunks.slice(0, cut).join(''))
  ctx.dropConnections()
  // The server keeps generating while the client is away.
  await ctx.streamText('content', chunks.slice(cut).join(''))
  usage(ctx, STREAM_ANSWER, t0, 500)
}

const interrupted: Scenario = async (ctx) => {
  started(ctx)
  await ctx.sleep(500)
  await ctx.streamText('content', STREAM_ANSWER, { stopAfter: 18 })
  await ctx.sleep(400)
  ctx.fail('INTERRUPTED', 'This answer stopped when the server restarted.', true)
}

export const modelUnavailable: Scenario = async (ctx) => {
  await ctx.sleep(700)
  ctx.fail('MODEL_UNAVAILABLE', 'Can’t reach the model. Start Ollama, then retry. Your message is saved.', true)
}

const length: Scenario = async (ctx) => {
  const t0 = Date.now()
  started(ctx)
  await ctx.sleep(500)
  await ctx.streamText('content', STREAM_ANSWER, { stopAfter: 60 })
  usage(ctx, STREAM_ANSWER, t0, 500)
  ctx.emit('generation_completed', { generationId: ctx.generationId, finishReason: 'length' })
}

export const scenarios: Record<ScenarioId, Scenario> = {
  normal,
  reasoning,
  queued,
  slow_first_token: slowFirstToken,
  tools: needs('web_search', tools),
  documents: needs('document_search', documents),
  tool_failed: needs('read_page', toolFailed),
  approval: needs('save_note', approvalScenario()),
  approval_expires: needs('save_note', approvalScenario(5000)),
  drop_connection: dropConnection,
  interrupted,
  model_unavailable: modelUnavailable,
  truncated,
  length,
  diagram: (ctx) => answer(ctx, DIAGRAM_ANSWER),
  diagram_invalid: (ctx) => answer(ctx, BROKEN_DIAGRAM_ANSWER),
  // Rejected at send time with 413; never reaches the engine.
  context_too_large: normal,
  // Rejected at send time with 503.
  model_busy: normal,
}
