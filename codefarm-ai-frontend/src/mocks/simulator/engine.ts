/**
 * Generation simulator. Mirrors the backend turn lifecycle (plan section 8):
 *
 * - A generation runs on its own, independent of any HTTP connection.
 * - Every event gets a sequential id and goes into a buffer, so a client can reconnect
 *   with Last-Event-ID and receive exactly what it missed.
 * - Content is accumulated into the stored assistant message as it streams.
 * - Cancel keeps the partial text; terminal events end every open stream.
 */
import { applyEvent, initialAnswer, messageStatusFor, type AnswerState } from '@/api/accumulate'
import type { AttachmentPart, ErrorCode, GenerationEvent, SseEventName, SseEventPayloads } from '@/api/types'
import type { ToolName } from '@/api/types'
import { isTerminalEvent } from '@/api/types'
import type { Db } from '../db'
import { touch } from '../db'
import { attachmentsIn, buildManifest, truncationFor } from '../manifest'
import { addMemory, canRemember, looksSecret, sameMemory, suggestionFrom } from '../memory'
import { plainText } from '../search'

type Payload<K extends SseEventName> = Omit<SseEventPayloads[K], 'v'>
export type Decision = 'approved' | 'rejected' | 'expired'
/** `arguments` is set when the user edited them before approving. */
export interface DecisionResult {
  decision: Decision
  arguments?: Record<string, unknown>
}

export interface ScenarioContext {
  readonly generationId: string
  readonly modelId: string
  readonly contextWindow: number
  /** From the context manifest, so the events and the manifest agree. */
  readonly estimatedPromptTokens: number
  /** Files sent with the message being answered. */
  readonly attachments: AttachmentPart[]
  /** The user's message as plain text. */
  readonly requestText: string
  /** Null for the general assistant. */
  readonly assistantId: string | null
  /** The assistant's tool policy. The general assistant may use every tool. */
  canUse(tool: ToolName): boolean
  /** Saves a memory the user asked for, unless memory is off or the chat is temporary. */
  remember(content: string): 'saved' | 'off' | 'temporary' | 'secret'
  /** A new UUID that is the same every time this generation is replayed (for tool executions). */
  newId(): string
  emit<K extends SseEventName>(event: K, data: Payload<K>): void
  /** Resolves after `ms` (scaled). Throws `Cancelled` if the generation is cancelled. */
  sleep(ms: number): Promise<void>
  /** Streams text word by word, as content or reasoning deltas. */
  streamText(kind: 'content' | 'thinking', text: string, opts?: { msPerChunk?: number; stopAfter?: number }): Promise<void>
  /** Waits for approve/reject from the API, or expires after `timeoutMs` of real time. */
  waitForDecision(executionId: string, timeoutMs: number): Promise<DecisionResult>
  /** Closes every open SSE connection, as a network drop would. The generation continues. */
  dropConnections(): void
  /** Emits generation_failed and stops the scenario. */
  fail(code: ErrorCode, message: string, retryable: boolean): never
}

export type Scenario = (ctx: ScenarioContext) => Promise<void>

class Cancelled extends Error {}
class Stopped extends Error {}

type Subscriber = { onEvent: (ev: GenerationEvent) => void; onDrop: () => void }

export class GenerationRun {
  readonly events: GenerationEvent[] = []
  answer: AnswerState = initialAnswer()
  readonly #subscribers = new Set<Subscriber>()
  readonly #abort = new AbortController()
  readonly #decisions = new Map<string, (d: DecisionResult) => void>()
  readonly id: string
  /** Scenario name, saved with the run so a reloaded mock can resume it. */
  readonly key: string

  constructor(id: string, key: string) {
    this.id = id
    this.key = key
  }

  get done() {
    const last = this.events[this.events.length - 1]
    return last !== undefined && isTerminalEvent(last.event)
  }

  get signal() {
    return this.#abort.signal
  }

  subscribe(sub: Subscriber) {
    this.#subscribers.add(sub)
    return () => this.#subscribers.delete(sub)
  }

  publish(ev: GenerationEvent) {
    this.events.push(ev)
    this.answer = applyEvent(this.answer, ev)
    for (const s of [...this.#subscribers]) s.onEvent(ev)
  }

  dropAll() {
    for (const s of [...this.#subscribers]) s.onDrop()
    this.#subscribers.clear()
  }

  cancel() {
    this.#abort.abort()
  }

  awaitDecision(executionId: string) {
    return new Promise<DecisionResult>((resolve) => this.#decisions.set(executionId, resolve))
  }

  /** Returns false if nothing was waiting for this execution. */
  decide(executionId: string, result: DecisionResult): boolean {
    const resolve = this.#decisions.get(executionId)
    if (!resolve) return false
    this.#decisions.delete(executionId)
    resolve(result)
    return true
  }
}

export interface EngineOptions {
  /** Read on every sleep, so the toolbar can change speed mid-answer. */
  delayScale: () => number
}

export class SimulatorEngine {
  readonly runs = new Map<string, GenerationRun>()
  /** executionId → generationId */
  readonly #executions = new Map<string, string>()
  private readonly db: Db
  private readonly options: EngineOptions

  constructor(db: Db, options: EngineOptions) {
    this.db = db
    this.options = options
  }

  /**
   * Starts a generation. With `replay`, the run resumes after a page refresh: the saved events
   * are restored into the buffer, and the scenario runs again without delays or emits until it
   * has caught up, then continues live. Scenarios are deterministic, so the continuation
   * matches what the original run would have produced.
   */
  start(generationId: string, scenario: Scenario, opts: { key?: string; replay?: GenerationEvent[] } = {}): GenerationRun {
    const run = new GenerationRun(generationId, opts.key ?? 'custom')
    for (const ev of opts.replay ?? []) run.publish(ev)
    this.runs.set(generationId, run)
    void this.#execute(run, scenario, opts.replay?.length ?? 0)
    return run
  }

  cancel(generationId: string): boolean {
    const run = this.runs.get(generationId)
    if (!run || run.done) return false
    run.cancel()
    return true
  }

  decide(executionId: string, decision: 'approved' | 'rejected', args?: Record<string, unknown>): boolean {
    return this.#runFor(executionId)?.decide(executionId, { decision, ...(args ? { arguments: args } : {}) }) ?? false
  }

  /** The approval this execution is waiting for, if it is still pending. */
  pendingApproval(executionId: string) {
    const approval = this.#runFor(executionId)?.answer.pendingApproval
    return approval?.executionId === executionId ? approval : undefined
  }

  #runFor(executionId: string) {
    const generationId = this.#executions.get(executionId)
    return generationId ? this.runs.get(generationId) : undefined
  }

  async #execute(run: GenerationRun, scenario: Scenario, replayed: number) {
    const generation = this.db.generations.get(run.id)!
    const model = this.db.models.find((m) => m.id === generation.modelId)!
    const manifest = buildManifest(this.db, generation, run.key)
    const request = this.db.messages.get(this.db.messages.get(generation.assistantMessageId)?.parentMessageId ?? '')
    const requestText = plainText(request?.content ?? [])
    const assistant = generation.assistantId ? this.db.assistants.get(generation.assistantId) : undefined
    let nextId = 1
    let idCounter = 0
    /** True while re-running the part of the scenario that was saved before a refresh. */
    const replaying = () => nextId <= replayed

    const emit = <K extends SseEventName>(event: K, data: Payload<K>) => {
      if (run.done) return
      if (replaying()) {
        nextId++
        return
      }
      const ev = { id: nextId++, event, data: { v: 1, ...data } } as unknown as GenerationEvent
      run.publish(ev)
      if (event === 'generation_started') generation.contextManifest = manifest
      this.#persist(run)
    }

    const scaled = (ms: number) => Math.round(ms * this.options.delayScale())

    const sleep = (ms: number) =>
      new Promise<void>((resolve, reject) => {
        if (run.signal.aborted) return reject(new Cancelled())
        if (replaying()) return resolve()
        const t = setTimeout(() => {
          run.signal.removeEventListener('abort', onAbort)
          resolve()
        }, scaled(ms))
        const onAbort = () => {
          clearTimeout(t)
          reject(new Cancelled())
        }
        run.signal.addEventListener('abort', onAbort, { once: true })
      })

    const ctx: ScenarioContext = {
      generationId: run.id,
      modelId: model.id,
      contextWindow: model.contextWindow,
      estimatedPromptTokens: manifest.estimatedPromptTokens,
      attachments: request ? attachmentsIn([request]) : [],
      requestText,
      assistantId: generation.assistantId ?? null,
      canUse: (tool) => !assistant || assistant.allowedTools.includes(tool),
      remember: (content) => {
        // After a refresh the outcome is read back from the event log, not decided again.
        if (replaying()) {
          const done = run.answer.content.find((p) => p.type === 'tool_call' && p.name === 'save_memory')
          if (done) return 'saved'
        }
        const { conversationId } = generation
        if (!this.db.settings.memoryEnabled) return 'off'
        if (!canRemember(this.db, conversationId)) return 'temporary'
        if (looksSecret(content)) return 'secret'
        const existing = sameMemory(this.db, content)
        if (existing) existing.status = 'active'
        else addMemory(this.db, { content, origin: 'explicit', status: 'active', sourceConversationId: conversationId })
        return 'saved'
      },
      newId: () => `${run.id.slice(0, 24)}${(++idCounter).toString(16).padStart(12, '0')}`,
      emit,
      sleep,
      async streamText(kind, text, opts = {}) {
        const chunks = text.match(/\s*\S+\s*/g) ?? []
        const limit = opts.stopAfter ?? chunks.length
        for (const chunk of chunks.slice(0, limit)) {
          await sleep(opts.msPerChunk ?? 40)
          emit(kind === 'content' ? 'content_delta' : 'thinking_delta', { text: chunk })
        }
      },
      waitForDecision: (executionId, timeoutMs) =>
        new Promise<DecisionResult>((resolve, reject) => {
          if (run.signal.aborted) return reject(new Cancelled())
          if (replaying()) {
            const earlier = decisionIn(run.events, executionId)
            if (earlier) return resolve(earlier)
          }
          this.#executions.set(executionId, run.id)
          // Expiry is real time, not scaled: approvals are decided by a person. After a
          // refresh, the deadline is the one already sent to the client.
          const timer = setTimeout(() => run.decide(executionId, { decision: 'expired' }), remainingMs(run.events, executionId, timeoutMs))
          const onAbort = () => {
            clearTimeout(timer)
            reject(new Cancelled())
          }
          run.signal.addEventListener('abort', onAbort, { once: true })
          void run.awaitDecision(executionId).then((decision) => {
            clearTimeout(timer)
            run.signal.removeEventListener('abort', onAbort)
            resolve(decision)
          })
        }),
      dropConnections: () => {
        if (!replaying()) run.dropAll()
      },
      fail(code, message, retryable) {
        emit('generation_failed', { generationId: run.id, code, message, retryable })
        throw new Stopped()
      },
    }

    try {
      emit('generation_queued', { generationId: run.id, position: 0 })
      await scenario(ctx)
      if (!run.done) {
        // Stands in for the background job that looks for things worth remembering.
        const idea = suggestionFrom(requestText)
        if (idea && !replaying() && canRemember(this.db, generation.conversationId) && !sameMemory(this.db, idea)) {
          addMemory(this.db, { content: idea, origin: 'extracted', status: 'candidate', sourceConversationId: generation.conversationId })
        }
        emit('generation_completed', { generationId: run.id, finishReason: 'stop' })
      }
    } catch (err) {
      if (err instanceof Cancelled) emit('generation_cancelled', { generationId: run.id })
      else if (!(err instanceof Stopped)) {
        console.error('[simulator] scenario crashed', err)
        emit('generation_failed', { generationId: run.id, code: 'INTERNAL', message: 'Something went wrong.', retryable: true })
      }
    }
  }

  /** Writes the accumulated answer to the stored message and generation, like the server's flush. */
  #persist(run: GenerationRun) {
    const generation = this.db.generations.get(run.id)
    if (!generation) return
    const message = this.db.messages.get(generation.assistantMessageId)
    const a = run.answer
    const nowIso = new Date().toISOString()

    generation.status = a.status
    if (a.status !== 'queued' && !generation.startedAt) generation.startedAt = nowIso
    if (!generation.firstTokenAt && a.content.length > 0) generation.firstTokenAt = nowIso
    if (a.usage) {
      generation.usage = a.usage
      generation.truncation = truncationFor(a.usage, generation.contextManifest)
    }
    if (a.finishReason) generation.finishReason = a.finishReason
    if (a.error) {
      generation.errorCode = a.error.code
      generation.errorDetail = a.error.message
    }
    if (run.done) generation.completedAt = nowIso

    if (message) {
      message.content = a.content
      message.status = messageStatusFor(a.status)
    }
    if (run.done) {
      const conversation = this.db.conversations.get(generation.conversationId)
      if (conversation?.activeGenerationId === run.id) conversation.activeGenerationId = null
      touch(this.db, generation.conversationId)
    }
  }
}

/** The decision already recorded in the event log for an execution, if any. */
function decisionIn(events: GenerationEvent[], executionId: string): DecisionResult | undefined {
  for (const ev of events) {
    if (ev.event === 'tool_call_started' && ev.data.executionId === executionId) {
      return { decision: 'approved', ...(ev.data.arguments ? { arguments: ev.data.arguments } : {}) }
    }
    if (ev.event === 'tool_call_completed' && ev.data.executionId === executionId) {
      if (ev.data.status === 'rejected' || ev.data.status === 'expired') return { decision: ev.data.status }
      return { decision: 'approved' }
    }
  }
  return undefined
}

function remainingMs(events: GenerationEvent[], executionId: string, fallback: number): number {
  const request = events.find((ev) => ev.event === 'tool_approval_required' && ev.data.executionId === executionId)
  if (request?.event !== 'tool_approval_required') return fallback
  return Math.max(0, Date.parse(request.data.expiresAt) - Date.now())
}
