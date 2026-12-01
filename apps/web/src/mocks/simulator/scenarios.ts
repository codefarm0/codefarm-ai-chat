/**
 * Scripted generations. Each one reproduces a case the real backend can produce,
 * so the UI is built against hard cases, not just the happy path.
 */
import {
  APPROVAL_ANSWER_APPROVED,
  APPROVAL_ANSWER_EXPIRED,
  APPROVAL_ANSWER_REJECTED,
  STREAM_ANSWER,
  STREAM_REASONING,
  TOOLS_ANSWER,
} from '../fixtures'
import type { ScenarioId } from '../settings'
import type { Scenario, ScenarioContext } from './engine'

const words = (text: string) => (text.match(/\S+/g) ?? []).length
const approxTokens = (text: string) => Math.round(words(text) * 1.3)

const PROMPT_TOKENS = 6104

function started(ctx: ScenarioContext) {
  ctx.emit('generation_started', {
    generationId: ctx.generationId,
    modelId: ctx.modelId,
    contextWindow: ctx.contextWindow,
    estimatedPromptTokens: PROMPT_TOKENS - 80,
  })
}

function usage(ctx: ScenarioContext, text: string, startedAt: number, firstTokenMs = 620) {
  const completionTokens = approxTokens(text)
  const totalDurationMs = Math.max(Date.now() - startedAt, 1)
  ctx.emit('usage', {
    promptTokens: PROMPT_TOKENS,
    completionTokens,
    estimatedPromptTokens: PROMPT_TOKENS - 80,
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

const normal: Scenario = (ctx) => answer(ctx, STREAM_ANSWER)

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

const tools: Scenario = async (ctx) => {
  const t0 = Date.now()
  started(ctx)
  await ctx.sleep(500)

  const search = ctx.newId()
  ctx.emit('tool_call_requested', { executionId: search, name: 'web_search', arguments: { query: 'kafka cooperative sticky assignor' } })
  ctx.emit('tool_call_started', { executionId: search, name: 'web_search' })
  await ctx.sleep(1200)
  ctx.emit('tool_call_completed', { executionId: search, name: 'web_search', status: 'succeeded', durationMs: 1180, summary: '5 results' })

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
export function approvalScenario(timeoutMs = 60_000): Scenario {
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

    const decision = await ctx.waitForDecision(executionId, timeoutMs)
    let text: string
    if (decision === 'approved') {
      ctx.emit('tool_call_started', { executionId, name: 'save_note' })
      await ctx.sleep(600)
      ctx.emit('tool_call_completed', { executionId, name: 'save_note', status: 'succeeded', durationMs: 580, summary: 'Note saved' })
      text = APPROVAL_ANSWER_APPROVED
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
  tools,
  approval: approvalScenario(),
  drop_connection: dropConnection,
  interrupted,
  model_unavailable: modelUnavailable,
  length,
  // Rejected at send time with 413; never reaches the engine.
  context_too_large: normal,
}
