/**
 * MSW handlers implementing docs/api/openapi.yaml against the in-memory db and simulator.
 * Built by a factory so each test can get a fresh, isolated backend.
 */
import { http, HttpResponse, type HttpResponseResolver } from 'msw'
import { encodeComment, encodeEvent, encodeRetry } from '@/api/sse'
import type {
  Conversation,
  ConversationPage,
  CreateConversationRequest,
  ConversationSearchResult,
  EditMessageRequest,
  ErrorCode,
  FeedbackRequest,
  Generation,
  GenerationEvent,
  LoginRequest,
  Model,
  RegenerateRequest,
  RegisterRequest,
  SendMessageAccepted,
  SendMessageRequest,
  SetActiveLeafRequest,
  UpdateConversationRequest,
} from '@/api/types'
import {
  activeThread,
  createConversation,
  createDb,
  deepestLeaf,
  deleteConversation,
  insertMessage,
  purgeExpiredTemporary,
  touch,
  uuid,
  withSiblings,
  type Db,
} from './db'
import { exportFileName, exportJson, exportMarkdown } from './export'
import { toDb, type MockSnapshot } from './persist'
import { matchConversation } from './search'
import { getMockSettings, type ScenarioId } from './settings'
import { SimulatorEngine } from './simulator/engine'
import { modelUnavailable, scenarios } from './simulator/scenarios'

const BASE = '*/api/v1'
const HEARTBEAT_MS = 15_000
const RESERVED_OUTPUT_TOKENS = 2048

const PROBLEM_TITLES: Partial<Record<ErrorCode, string>> = {
  UNAUTHENTICATED: 'Not signed in',
  NOT_FOUND: 'Not found',
  VALIDATION_FAILED: 'Invalid request',
  GENERATION_ACTIVE: 'An answer is already being generated',
  GENERATION_ENDED: 'The generation has already ended',
  CONTEXT_TOO_LARGE: 'Message too large',
  MODEL_NOT_FOUND: 'Unknown model',
  CONFLICT: 'Conflict',
}

export function problem(status: number, code: ErrorCode, detail?: string) {
  return HttpResponse.json(
    {
      type: `https://codefarm.local/problems/${code.toLowerCase().replaceAll('_', '-')}`,
      title: PROBLEM_TITLES[code] ?? code,
      status,
      code,
      ...(detail ? { detail } : {}),
    },
    { status, headers: { 'Content-Type': 'application/problem+json' } },
  )
}

/** One SSE connection as the mock saw it. Useful in devtools and in e2e tests. */
export interface StreamConnection {
  generationId: string
  lastEventId: number | null
}

export interface MockBackend {
  db: Db
  engine: SimulatorEngine
  connections: StreamConnection[]
  handlers: ReturnType<typeof createHandlers>
}

/**
 * Creates a fresh backend, or restores a saved one (see persist.ts). Restoring resumes every
 * generation that was still running when the page went away.
 */
export function createMockBackend(options: { restore?: MockSnapshot } = {}): MockBackend {
  const db = options.restore ? toDb(options.restore) : createDb()
  purgeExpiredTemporary(db)
  const engine = new SimulatorEngine(db, { delayScale: () => getMockSettings().delayScale })
  const connections: StreamConnection[] = []

  const saved = new Map(options.restore?.runs.map((r) => [r.generationId, r]))
  for (const g of db.generations.values()) {
    if (g.status !== 'queued' && g.status !== 'running' && g.status !== 'awaiting_approval') continue
    const run = saved.get(g.id)
    const scenario = run ? scenarios[run.key as ScenarioId] : undefined
    if (run && scenario) {
      engine.start(g.id, scenario, { key: run.key, replay: run.events })
    } else {
      // Nothing to resume from: treat it like the server's restart recovery.
      g.status = 'interrupted'
      g.errorCode = 'INTERRUPTED'
      g.errorDetail = 'This answer stopped when the server restarted.'
      const message = db.messages.get(g.assistantMessageId)
      if (message) message.status = 'interrupted'
      const c = db.conversations.get(g.conversationId)
      if (c?.activeGenerationId === g.id) c.activeGenerationId = null
    }
  }
  return { db, engine, connections, handlers: createHandlers(db, engine, connections) }
}

function terminalEventFor(g: Generation): GenerationEvent | null {
  const base = { id: 1 }
  switch (g.status) {
    case 'completed':
      return { ...base, event: 'generation_completed', data: { v: 1, generationId: g.id, finishReason: g.finishReason ?? 'stop' } }
    case 'cancelled':
      return { ...base, event: 'generation_cancelled', data: { v: 1, generationId: g.id } }
    case 'failed':
    case 'interrupted':
      return {
        ...base,
        event: 'generation_failed',
        data: {
          v: 1,
          generationId: g.id,
          code: g.status === 'interrupted' ? 'INTERRUPTED' : (g.errorCode ?? 'INTERNAL'),
          message: g.errorDetail ?? 'This answer did not finish.',
          retryable: true,
        },
      }
    default:
      return null
  }
}

const formatK = (tokens: number) => `${Math.round(tokens / 1000)}K`

export function createHandlers(db: Db, engine: SimulatorEngine, connections: StreamConnection[] = []) {
  const latency = () =>
    new Promise((r) => setTimeout(r, Math.round(120 * getMockSettings().delayScale)))

  /** Wraps a resolver with the session check and simulated latency. */
  const authed =
    <R extends HttpResponseResolver<any, any, any>>(resolver: R): R =>
    (async (info: Parameters<R>[0]) => {
      await latency()
      if (!db.signedIn) return problem(401, 'UNAUTHENTICATED')
      return resolver(info)
    }) as R

  /** 413 when the text can't fit the model's context window (or the toolbar forces it). */
  function tooLarge(model: Model, text: string) {
    const estimated = Math.ceil(text.length / 4)
    const budget = model.contextWindow - RESERVED_OUTPUT_TOKENS
    if (getMockSettings().scenario !== 'context_too_large' && estimated <= budget) return null
    const shown = Math.max(estimated, Math.round(model.contextWindow * 1.1))
    return problem(
      413,
      'CONTEXT_TOO_LARGE',
      `This message is about ${formatK(shown)} tokens. ${model.id} can take ${formatK(model.contextWindow)}, so nothing was sent.`,
    )
  }

  /** Inserts an empty assistant message and a queued generation, then starts the simulator. */
  function startGeneration(c: Conversation, parentMessageId: string, model: Model): SendMessageAccepted {
    const generationId = uuid()
    const assistant = insertMessage(db, {
      conversationId: c.id,
      parentMessageId,
      role: 'assistant',
      content: [],
      status: 'pending',
      modelId: model.id,
      generationId,
    })
    db.generations.set(generationId, {
      id: generationId,
      conversationId: c.id,
      assistantMessageId: assistant.id,
      modelId: model.id,
      status: 'queued',
      finishReason: null,
      errorCode: null,
      errorDetail: null,
      usage: null,
      queuedAt: new Date().toISOString(),
      startedAt: null,
      firstTokenAt: null,
      completedAt: null,
    })
    c.activeLeafMessageId = assistant.id
    c.activeGenerationId = generationId
    touch(db, c.id)

    const settings = getMockSettings()
    const key: ScenarioId = settings.ollamaDown ? 'model_unavailable' : settings.scenario
    engine.start(generationId, settings.ollamaDown ? modelUnavailable : scenarios[key], { key })
    return { userMessageId: parentMessageId, assistantMessageId: assistant.id, generationId }
  }

  return [
    // ---------- System ----------
    http.get(`${BASE}/health`, () => {
      const ollamaDown = getMockSettings().ollamaDown
      return HttpResponse.json({
        status: ollamaDown ? 'degraded' : 'up',
        components: {
          database: { status: 'up' },
          ollama: ollamaDown
            ? { status: 'down', detail: 'Connection refused at localhost:11434' }
            : { status: 'up', detail: 'Ollama 0.13 at localhost:11434' },
        },
      })
    }),

    // ---------- Auth ----------
    http.post(`${BASE}/auth/login`, async ({ request }) => {
      await latency()
      const body = (await request.json()) as LoginRequest
      if (!body.email || !body.password || body.password === 'wrong') {
        return problem(401, 'UNAUTHENTICATED', 'Email or password is incorrect.')
      }
      db.signedIn = true
      db.user = { ...db.user, email: body.email }
      return HttpResponse.json(db.user)
    }),
    http.post(`${BASE}/auth/register`, async ({ request }) => {
      await latency()
      const body = (await request.json()) as RegisterRequest
      if (body.email === 'taken@codefarm.local') return problem(409, 'CONFLICT', 'An account with this email already exists.')
      if (!body.password || body.password.length < 12) return problem(400, 'VALIDATION_FAILED', 'Use at least 12 characters.')
      db.signedIn = true
      db.user = { ...db.user, email: body.email, displayName: body.displayName }
      return HttpResponse.json(db.user, { status: 201 })
    }),
    http.post(`${BASE}/auth/logout`, async () => {
      await latency()
      db.signedIn = false
      return new HttpResponse(null, { status: 204 })
    }),
    http.get(`${BASE}/auth/me`, authed(() => HttpResponse.json(db.user))),

    // ---------- Models ----------
    http.get(`${BASE}/models`, authed(() => HttpResponse.json(db.models))),

    // ---------- Conversations ----------
    http.get(
      `${BASE}/conversations`,
      authed(({ request }) => {
        purgeExpiredTemporary(db)
        const url = new URL(request.url)
        const status = url.searchParams.get('status') ?? 'active'
        const limit = Math.min(Number(url.searchParams.get('limit') ?? 30), 100)
        const offset = Number(url.searchParams.get('cursor') ?? 0)
        const all = [...db.conversations.values()]
          .filter((c) => c.status === status && !c.isTemporary)
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        const items = all.slice(offset, offset + limit)
        const page: ConversationPage = {
          items,
          nextCursor: offset + limit < all.length ? String(offset + limit) : null,
        }
        return HttpResponse.json(page)
      }),
    ),
    http.post(
      `${BASE}/conversations`,
      authed(async ({ request }) => {
        const body = (await request.json()) as CreateConversationRequest
        if (body.modelId && !db.models.some((m) => m.id === body.modelId)) {
          return problem(400, 'MODEL_NOT_FOUND', `No model called ${body.modelId}.`)
        }
        const conversation = createConversation(db, {
          ...(body.title ? { title: body.title } : {}),
          ...(body.modelId ? { defaultModelId: body.modelId } : {}),
          isTemporary: body.isTemporary ?? false,
        })
        return HttpResponse.json(conversation, { status: 201 })
      }),
    ),
    // Registered before /conversations/:conversationId so "search" isn't read as an id.
    http.get(
      `${BASE}/conversations/search`,
      authed(({ request }) => {
        purgeExpiredTemporary(db)
        const url = new URL(request.url)
        const q = (url.searchParams.get('q') ?? '').trim()
        if (q.length < 2) return problem(400, 'VALIDATION_FAILED', 'Type at least 2 characters.')
        const limit = Math.min(Number(url.searchParams.get('limit') ?? 20) || 20, 50)
        const messages = [...db.messages.values()]
        const items = [...db.conversations.values()]
          .filter((c) => !c.isTemporary)
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
          .map((c) => matchConversation(c, messages.filter((m) => m.conversationId === c.id), q))
          .filter((hit) => hit !== null)
          .slice(0, limit)
        return HttpResponse.json({ query: q, items } satisfies ConversationSearchResult)
      }),
    ),
    http.get(
      `${BASE}/conversations/:conversationId`,
      authed(({ params }) => {
        const c = db.conversations.get(params.conversationId as string)
        return c ? HttpResponse.json(c) : problem(404, 'NOT_FOUND')
      }),
    ),
    http.patch(
      `${BASE}/conversations/:conversationId`,
      authed(async ({ params, request }) => {
        const c = db.conversations.get(params.conversationId as string)
        if (!c) return problem(404, 'NOT_FOUND')
        const body = (await request.json()) as UpdateConversationRequest
        if (Object.keys(body).length === 0) return problem(400, 'VALIDATION_FAILED', 'Nothing to change.')
        if (body.title !== undefined && !body.title.trim()) return problem(400, 'VALIDATION_FAILED', 'A chat needs a name.')
        if (body.defaultModelId !== undefined) {
          if (!db.models.some((m) => m.id === body.defaultModelId)) {
            return problem(400, 'MODEL_NOT_FOUND', `No model called ${body.defaultModelId}.`)
          }
          c.defaultModelId = body.defaultModelId
        }
        if (body.title !== undefined) {
          c.title = body.title.trim()
          c.titleSource = 'user'
        }
        if (body.status !== undefined) c.status = body.status
        if (body.projectId !== undefined) c.projectId = body.projectId
        touch(db, c.id)
        return HttpResponse.json(c)
      }),
    ),
    http.delete(
      `${BASE}/conversations/:conversationId`,
      authed(({ params }) => {
        const id = params.conversationId as string
        const c = db.conversations.get(id)
        if (!c) return problem(404, 'NOT_FOUND')
        if (c.activeGenerationId) engine.cancel(c.activeGenerationId)
        deleteConversation(db, id)
        return new HttpResponse(null, { status: 204 })
      }),
    ),

    http.get(
      `${BASE}/conversations/:conversationId/export`,
      authed(({ params, request }) => {
        const c = db.conversations.get(params.conversationId as string)
        if (!c) return problem(404, 'NOT_FOUND')
        const format = new URL(request.url).searchParams.get('format') === 'json' ? 'json' : 'markdown'
        const messages = activeThread(db, c.id)
        const headers = { 'Content-Disposition': `attachment; filename="${exportFileName(c.title, format)}"` }
        return format === 'json'
          ? HttpResponse.json(exportJson(c, messages), { headers })
          : new HttpResponse(exportMarkdown(c, messages), {
              headers: { ...headers, 'Content-Type': 'text/markdown; charset=utf-8' },
            })
      }),
    ),

    // ---------- Messages ----------
    http.put(
      `${BASE}/conversations/:conversationId/active-leaf`,
      authed(async ({ params, request }) => {
        const c = db.conversations.get(params.conversationId as string)
        if (!c) return problem(404, 'NOT_FOUND')
        const body = (await request.json()) as SetActiveLeafRequest
        const message = db.messages.get(body.messageId)
        if (!message || message.conversationId !== c.id) {
          return problem(400, 'VALIDATION_FAILED', 'That message is not in this chat.')
        }
        if (c.activeGenerationId) return problem(409, 'GENERATION_ACTIVE')
        c.activeLeafMessageId = deepestLeaf(db, message.id)
        return HttpResponse.json({ conversationId: c.id, activeLeafMessageId: c.activeLeafMessageId, messages: activeThread(db, c.id) })
      }),
    ),
    http.get(
      `${BASE}/conversations/:conversationId/messages`,
      authed(({ params }) => {
        const c = db.conversations.get(params.conversationId as string)
        if (!c) return problem(404, 'NOT_FOUND')
        return HttpResponse.json({
          conversationId: c.id,
          activeLeafMessageId: c.activeLeafMessageId ?? null,
          messages: activeThread(db, c.id),
        })
      }),
    ),
    http.post(
      `${BASE}/conversations/:conversationId/messages`,
      authed(async ({ params, request }) => {
        const c = db.conversations.get(params.conversationId as string)
        if (!c) return problem(404, 'NOT_FOUND')
        const body = (await request.json()) as SendMessageRequest

        const previous = db.sends.get(body.clientMessageId)
        if (previous) return HttpResponse.json(previous, { status: 202 })

        if (!body.text?.trim()) return problem(400, 'VALIDATION_FAILED', 'Message is empty.')
        if (c.activeGenerationId) return problem(409, 'GENERATION_ACTIVE')

        const model = db.models.find((m) => m.id === (body.modelId ?? c.defaultModelId))
        if (!model) return problem(400, 'MODEL_NOT_FOUND')

        const large = tooLarge(model, body.text)
        if (large) return large

        const parentMessageId = body.parentMessageId ?? c.activeLeafMessageId ?? null
        const user = insertMessage(db, {
          conversationId: c.id,
          parentMessageId,
          role: 'user',
          content: [{ type: 'text', text: body.text }],
          status: 'complete',
        })
        if (c.titleSource === 'default') {
          // Stands in for the background title job.
          c.title = body.text.split(/\s+/).slice(0, 6).join(' ').slice(0, 60)
          c.titleSource = 'generated'
        }
        const accepted = startGeneration(c, user.id, model)
        db.sends.set(body.clientMessageId, accepted)
        return HttpResponse.json(accepted, { status: 202 })
      }),
    ),

    http.post(
      `${BASE}/messages/:messageId/regenerate`,
      authed(async ({ params, request }) => {
        const message = db.messages.get(params.messageId as string)
        if (!message) return problem(404, 'NOT_FOUND')
        if (message.role !== 'assistant' || !message.parentMessageId) {
          return problem(400, 'VALIDATION_FAILED', 'Only an assistant answer can be regenerated.')
        }
        const c = db.conversations.get(message.conversationId)
        if (!c) return problem(404, 'NOT_FOUND')
        if (c.activeGenerationId) return problem(409, 'GENERATION_ACTIVE')

        const text = await request.text()
        const body = (text ? JSON.parse(text) : {}) as RegenerateRequest
        const model = db.models.find((m) => m.id === (body.modelId ?? message.modelId ?? c.defaultModelId))
        if (!model) return problem(400, 'MODEL_NOT_FOUND')

        return HttpResponse.json(startGeneration(c, message.parentMessageId, model), { status: 202 })
      }),
    ),

    http.post(
      `${BASE}/messages/:messageId/edit`,
      authed(async ({ params, request }) => {
        const original = db.messages.get(params.messageId as string)
        if (!original) return problem(404, 'NOT_FOUND')
        const body = (await request.json()) as EditMessageRequest

        const previous = db.sends.get(body.clientMessageId)
        if (previous) return HttpResponse.json(previous, { status: 202 })

        if (original.role !== 'user') return problem(400, 'VALIDATION_FAILED', 'Only your own messages can be edited.')
        if (!body.text?.trim()) return problem(400, 'VALIDATION_FAILED', 'Message is empty.')
        const c = db.conversations.get(original.conversationId)
        if (!c) return problem(404, 'NOT_FOUND')
        if (c.activeGenerationId) return problem(409, 'GENERATION_ACTIVE')

        const model = db.models.find((m) => m.id === (body.modelId ?? c.defaultModelId))
        if (!model) return problem(400, 'MODEL_NOT_FOUND')
        const large = tooLarge(model, body.text)
        if (large) return large

        const edited = insertMessage(db, {
          conversationId: c.id,
          parentMessageId: original.parentMessageId,
          role: 'user',
          content: [{ type: 'text', text: body.text }],
          status: 'complete',
        })
        const accepted = startGeneration(c, edited.id, model)
        db.sends.set(body.clientMessageId, accepted)
        return HttpResponse.json(accepted, { status: 202 })
      }),
    ),
    http.put(
      `${BASE}/messages/:messageId/feedback`,
      authed(async ({ params, request }) => {
        const message = db.messages.get(params.messageId as string)
        if (!message) return problem(404, 'NOT_FOUND')
        if (message.role !== 'assistant') return problem(400, 'VALIDATION_FAILED', 'Only answers take feedback.')
        const body = (await request.json()) as FeedbackRequest
        if (body.rating !== null && body.rating !== 'up' && body.rating !== 'down') {
          return problem(400, 'VALIDATION_FAILED', 'Rating must be up, down or null.')
        }
        message.feedback = body.rating
        return HttpResponse.json(withSiblings(db, message))
      }),
    ),

    // ---------- Generations ----------
    http.get(
      `${BASE}/generations/:generationId`,
      authed(({ params }) => {
        const g = db.generations.get(params.generationId as string)
        return g ? HttpResponse.json(g) : problem(404, 'NOT_FOUND')
      }),
    ),
    http.post(
      `${BASE}/generations/:generationId/cancel`,
      authed(({ params }) => {
        const id = params.generationId as string
        const g = db.generations.get(id)
        if (!g) return problem(404, 'NOT_FOUND')
        if (!engine.cancel(id)) return problem(409, 'GENERATION_ENDED')
        return HttpResponse.json(g, { status: 202 })
      }),
    ),
    http.get(`${BASE}/generations/:generationId/events`, ({ params, request }) => {
      if (!db.signedIn) return problem(401, 'UNAUTHENTICATED')
      const id = params.generationId as string
      const generation = db.generations.get(id)
      if (!generation) return problem(404, 'NOT_FOUND')

      // Header wins over the query parameter, per the contract.
      const resumeFrom = request.headers.get('Last-Event-ID') ?? new URL(request.url).searchParams.get('lastEventId')
      const lastEventId = Number(resumeFrom ?? 0) || 0
      connections.push({ generationId: id, lastEventId: resumeFrom === null ? null : lastEventId })
      const run = engine.runs.get(id)
      const encoder = new TextEncoder()
      let cleanup = () => {}

      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          let closed = false
          const send = (text: string) => {
            if (!closed) controller.enqueue(encoder.encode(text))
          }
          const close = () => {
            if (closed) return
            closed = true
            cleanup()
            controller.close()
          }
          const sendEvent = (ev: GenerationEvent) => send(encodeEvent(ev.id, ev.event, ev.data))

          send(encodeRetry(1000))

          // No buffer (seeded or ended long ago): one terminal event, then the client uses REST.
          if (!run) {
            const terminal = terminalEventFor(generation)
            if (terminal) sendEvent(terminal)
            close()
            return
          }

          for (const ev of run.events) if (ev.id > lastEventId) sendEvent(ev)
          if (run.done) {
            close()
            return
          }

          const heartbeat = setInterval(() => send(encodeComment('ping')), HEARTBEAT_MS)
          const unsubscribe = run.subscribe({
            onEvent(ev) {
              sendEvent(ev)
              if (run.done) close()
            },
            onDrop: close,
          })
          cleanup = () => {
            clearInterval(heartbeat)
            unsubscribe()
          }
        },
        cancel() {
          cleanup()
        },
      })

      return new HttpResponse(body, {
        headers: {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
        },
      })
    }),

    // ---------- Tools ----------
    http.post(
      `${BASE}/tool-executions/:executionId/approve`,
      authed(({ params }) =>
        engine.decide(params.executionId as string, 'approved')
          ? new HttpResponse(null, { status: 204 })
          : problem(409, 'CONFLICT', 'This approval is no longer pending.'),
      ),
    ),
    http.post(
      `${BASE}/tool-executions/:executionId/reject`,
      authed(({ params }) =>
        engine.decide(params.executionId as string, 'rejected')
          ? new HttpResponse(null, { status: 204 })
          : problem(409, 'CONFLICT', 'This approval is no longer pending.'),
      ),
    ),
  ]
}
