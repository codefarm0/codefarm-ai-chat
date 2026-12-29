/**
 * MSW handlers implementing docs/api/openapi.yaml against the in-memory db and simulator.
 * Built by a factory so each test can get a fresh, isolated backend.
 */
import { http, HttpResponse, type HttpResponseResolver } from 'msw'
import { encodeComment, encodeEvent, encodeRetry } from '@/api/sse'
import type {
  AccountExport,
  ApproveToolRequest,
  Assistant,
  AttachmentPart,
  Conversation,
  ConversationPage,
  CreateAssistantRequest,
  CreateConversationRequest,
  CreateMemoryRequest,
  CreateProjectRequest,
  ConversationSearchResult,
  DeleteAccountRequest,
  EditMessageRequest,
  ErrorCode,
  FeedbackRequest,
  Generation,
  GenerationEvent,
  LoginRequest,
  Model,
  ModelUsage,
  RegenerateRequest,
  RegisterRequest,
  SendMessageAccepted,
  SendMessageRequest,
  SetActiveLeafRequest,
  ToolInfo,
  ToolName,
  UpdateAssistantRequest,
  UpdateConversationRequest,
  UpdateMemoryRequest,
  UpdateProjectRequest,
  UpdateSettingsRequest,
  UpdateUserRequest,
} from '@/api/types'
import {
  activeThread,
  createConversation,
  createDb,
  deepestLeaf,
  deleteAssistant,
  deleteConversation,
  deleteProject,
  insertMessage,
  purgeExpiredTemporary,
  purgeUnsentAttachments,
  touch,
  uuid,
  withSiblings,
  type Db,
} from './db'
import { advance, detectType, MAX_FILE_BYTES, startProcessing, searchPassages, toDocument, type StoredDocument } from './documents'
import { exportFileName, exportJson, exportMarkdown } from './export'
import { optionsFor, promptVersionFor } from './manifest'
import { addMemory, looksSecret, sameMemory, toMemory } from './memory'
import { toDb, type MockSnapshot } from './persist'
import { matchConversation, plainText } from './search'
import { getMockSettings, type ScenarioId } from './settings'
import { SimulatorEngine } from './simulator/engine'
import { modelUnavailable, scenarios } from './simulator/scenarios'

const BASE = '*/api/v1'
/** As Spring Boot lists them with SearXNG running and the example MCP server connected. */
const MOCK_TOOLS: ToolInfo[] = [
  { name: 'calculator', title: 'Calculator', description: 'Calculates exactly.', source: 'built_in', needsApproval: false },
  { name: 'current_time', title: 'Time', description: 'Tells the date and time.', source: 'built_in', needsApproval: false },
  { name: 'document_search', title: 'File search', description: "Searches the user's files.", source: 'built_in', needsApproval: false },
  { name: 'model_info', title: 'Model info', description: 'Says which model is answering.', source: 'built_in', needsApproval: false },
  { name: 'read_page', title: 'Read page', description: 'Reads a public web page.', source: 'built_in', needsApproval: false },
  { name: 'save_note', title: 'Save note', description: 'Adds a note to your files.', source: 'built_in', needsApproval: true },
  { name: 'web_search', title: 'Web search', description: 'Searches the web.', source: 'built_in', needsApproval: false },
  { name: 'time__get_current_time', title: 'get_current_time', description: 'From the MCP server "time": Get the current time in a time zone.', source: 'mcp', server: 'time', needsApproval: false },
  { name: 'time__convert_time', title: 'convert_time', description: 'From the MCP server "time": Convert a time between zones.', source: 'mcp', server: 'time', needsApproval: true },
]

const TOOL_NAMES: ToolName[] = ['calculator', 'current_time', 'model_info', 'document_search', 'save_note', 'web_search', 'read_page']
const HEARTBEAT_MS = 15_000
const RESERVED_OUTPUT_TOKENS = 2048

const PROBLEM_TITLES: Partial<Record<ErrorCode, string>> = {
  UNAUTHENTICATED: 'Not signed in',
  NOT_FOUND: 'Not found',
  VALIDATION_FAILED: 'Invalid request',
  GENERATION_ACTIVE: 'An answer is already being generated',
  GENERATION_ENDED: 'The generation has already ended',
  CONTEXT_TOO_LARGE: 'Message too large',
  MODEL_BUSY: 'The model is busy',
  MODEL_NOT_FOUND: 'Unknown model',
  CONFLICT: 'Conflict',
  ATTACHMENT_NOT_READY: 'A file isn’t ready',
  FILE_TOO_LARGE: 'File too large',
  UNSUPPORTED_FILE_TYPE: 'File type not supported',
}

/** As the server checks it: relative, inside the folder, up to 255 characters. */
function validPath(path: string): boolean {
  const clean = path.replaceAll('\\', '/').trim()
  return clean.length > 0 && clean.length <= 255 && !clean.startsWith('/') && !clean.endsWith('/') && clean.split('/').every((p) => p.trim() !== '' && p !== '.' && p !== '..')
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
export function createMockBackend(options: { restore?: MockSnapshot; realAuth?: boolean } = {}): MockBackend {
  const db = options.restore ? toDb(options.restore) : createDb()
  // Spring Boot decides who is signed in, and the mock has no way to see its cookie.
  if (options.realAuth) db.signedIn = true
  purgeExpiredTemporary(db)
  purgeUnsentAttachments(db)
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

  /** 503 when the inference queue is full. Only the toolbar can cause it here. */
  const busy = () =>
    getMockSettings().scenario === 'model_busy'
      ? problem(503, 'MODEL_BUSY', 'The model is busy with other answers, so nothing was sent. Try again in a moment.')
      : null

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
      contextManifest: null,
      promptVersion: promptVersionFor(c.assistantId ?? null),
      assistantId: c.assistantId ?? null,
      options: optionsFor(db, model.id),
      truncation: null,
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

  /** Start of the latest answer on the active branch, for the project page. */
  function previewOf(c: Conversation): string | null {
    const last = activeThread(db, c.id).findLast((m) => m.role === 'assistant')
    return (last && plainText(last.content).slice(0, 140)) || null
  }

  /** Brings a document up to date before it is read: the mock's background job. */
  function current(doc: StoredDocument) {
    const { delayScale, ollamaDown } = getMockSettings()
    advance(doc, { delayScale, ollamaDown })
    return toDocument(doc)
  }

  /** Checks the fields that were sent. Returns the problem to answer with, if any. */
  function checkAssistant(a: UpdateAssistantRequest) {
    const bad = (text: string | undefined, max: number) => text !== undefined && (!text.trim() || text.length > max)
    if (bad(a.name, 60)) return problem(400, 'VALIDATION_FAILED', 'Give the assistant a name of up to 60 characters.')
    if (bad(a.instructions, 4000)) return problem(400, 'VALIDATION_FAILED', 'Write instructions of up to 4,000 characters.')
    if ((a.description?.length ?? 0) > 160) return problem(400, 'VALIDATION_FAILED', 'Use up to 160 characters for the description.')
    if (a.defaultModelId && !db.models.some((m) => m.id === a.defaultModelId)) return problem(400, 'MODEL_NOT_FOUND', `No model called ${a.defaultModelId}.`)
    if (a.allowedTools?.some((t) => !TOOL_NAMES.includes(t))) return problem(400, 'VALIDATION_FAILED', 'Unknown tool.')
    return null
  }

  /** The files to send, or the problem to answer with. Attaches nothing yet. */
  function checkAttachments(ids: string[], conversationId: string): StoredDocument[] | HttpResponse<any> {
    if (ids.length > 10) return problem(400, 'VALIDATION_FAILED', 'Attach up to 10 files.')
    const files: StoredDocument[] = []
    for (const id of new Set(ids)) {
      const doc = db.documents.get(id)
      if (!doc || doc.scope !== 'chat' || (doc.conversationId && doc.conversationId !== conversationId)) {
        return problem(400, 'VALIDATION_FAILED', 'An attached file is no longer available. Remove it and attach it again.')
      }
      if (current(doc).status !== 'ready') return problem(409, 'ATTACHMENT_NOT_READY', `${doc.fileName} isn’t ready yet.`)
      files.push(doc)
    }
    return files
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
    http.patch(
      `${BASE}/auth/me`,
      authed(async ({ request }) => {
        const body = (await request.json()) as UpdateUserRequest
        const displayName = body.displayName?.trim()
        if (!displayName || displayName.length > 80) return problem(400, 'VALIDATION_FAILED', 'Enter a name of up to 80 characters.')
        db.user = { ...db.user, displayName }
        return HttpResponse.json(db.user)
      }),
    ),

    // ---------- Settings, usage and account ----------
    http.get(`${BASE}/settings`, authed(() => HttpResponse.json(db.settings))),
    http.patch(
      `${BASE}/settings`,
      authed(async ({ request }) => {
        const body = (await request.json()) as UpdateSettingsRequest
        if (Object.keys(body).length === 0) return problem(400, 'VALIDATION_FAILED', 'Nothing to change.')
        if ((body.customInstructions?.length ?? 0) > 4000) return problem(400, 'VALIDATION_FAILED', 'Use up to 4,000 characters.')
        if (body.defaultModelId && !db.models.some((m) => m.id === body.defaultModelId)) {
          return problem(400, 'MODEL_NOT_FOUND', `No model called ${body.defaultModelId}.`)
        }
        db.settings = {
          ...db.settings,
          ...(body.customInstructions !== undefined ? { customInstructions: body.customInstructions.trim() } : {}),
          ...(body.defaultModelId !== undefined ? { defaultModelId: body.defaultModelId } : {}),
          ...(body.memoryEnabled !== undefined ? { memoryEnabled: body.memoryEnabled } : {}),
          updatedAt: new Date().toISOString(),
        }
        return HttpResponse.json(db.settings)
      }),
    ),
    http.get(
      `${BASE}/usage`,
      authed(({ request }) => {
        const days = Math.min(Math.max(Number(new URL(request.url).searchParams.get('days') ?? 30) || 30, 1), 365)
        const from = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString()
        const models = new Map<string, ModelUsage>()
        for (const g of db.generations.values()) {
          if (!g.usage || g.queuedAt < from) continue
          const row = models.get(g.modelId) ?? { modelId: g.modelId, answers: 0, promptTokens: 0, completionTokens: 0 }
          row.answers += 1
          row.promptTokens += g.usage.promptTokens
          row.completionTokens += g.usage.completionTokens
          models.set(g.modelId, row)
        }
        return HttpResponse.json({ from, models: [...models.values()].sort((a, b) => b.answers - a.answers) })
      }),
    ),
    http.get(
      `${BASE}/account/export`,
      authed(() => {
        const exportedAt = new Date().toISOString()
        const body: AccountExport = {
          version: 1,
          exportedAt,
          user: db.user,
          settings: db.settings,
          projects: [...db.projects.values()],
          documents: [...db.documents.values()].map(current),
          assistants: [...db.assistants.values()].filter((a) => !a.builtIn),
          memories: [...db.memories.values()].map((m) => toMemory(db, m)),
          conversations: [...db.conversations.values()].map((conversation) => ({
            conversation,
            messages: [...db.messages.values()].filter((m) => m.conversationId === conversation.id).map((m) => withSiblings(db, m)),
          })),
        }
        return HttpResponse.json(body, { headers: { 'Content-Disposition': `attachment; filename="codefarm-ai-export-${exportedAt.slice(0, 10)}.json"` } })
      }),
    ),
    http.delete(
      `${BASE}/account`,
      authed(async ({ request }) => {
        const body = (await request.json()) as DeleteAccountRequest
        if (!body.password || body.password === 'wrong') return problem(403, 'FORBIDDEN', 'That password is incorrect.')
        for (const g of db.generations.values()) engine.cancel(g.id)
        // The mock has one account, so the next sign-in starts again from the sample data.
        Object.assign(db, createDb(), { signedIn: false })
        return new HttpResponse(null, { status: 204 })
      }),
    ),

    // ---------- Memories ----------
    http.get(
      `${BASE}/memories`,
      authed(() => HttpResponse.json([...db.memories.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((m) => toMemory(db, m)))),
    ),
    http.post(
      `${BASE}/memories`,
      authed(async ({ request }) => {
        const content = ((await request.json()) as CreateMemoryRequest).content?.trim()
        if (!content || content.length > 500) return problem(400, 'VALIDATION_FAILED', 'Write a memory of up to 500 characters.')
        if (looksSecret(content)) return problem(400, 'VALIDATION_FAILED', 'This looks like a password or a key. Memories go into other chats, so they never keep one.')
        if (sameMemory(db, content)) return problem(409, 'CONFLICT', 'You already have this memory.')
        return HttpResponse.json(toMemory(db, addMemory(db, { content, origin: 'explicit', status: 'active', sourceConversationId: null })), { status: 201 })
      }),
    ),
    http.delete(
      `${BASE}/memories`,
      authed(() => {
        db.memories.clear()
        return new HttpResponse(null, { status: 204 })
      }),
    ),
    http.patch(
      `${BASE}/memories/:memoryId`,
      authed(async ({ params, request }) => {
        const memory = db.memories.get(params.memoryId as string)
        if (!memory) return problem(404, 'NOT_FOUND')
        const body = (await request.json()) as UpdateMemoryRequest
        if (Object.keys(body).length === 0) return problem(400, 'VALIDATION_FAILED', 'Nothing to change.')
        if (body.content !== undefined) {
          const content = body.content.trim()
          if (!content || content.length > 500) return problem(400, 'VALIDATION_FAILED', 'Write a memory of up to 500 characters.')
          if (looksSecret(content)) return problem(400, 'VALIDATION_FAILED', 'This looks like a password or a key. Memories go into other chats, so they never keep one.')
          if (sameMemory(db, content, memory.id)) return problem(409, 'CONFLICT', 'You already have this memory.')
          memory.content = content
        }
        if (body.status !== undefined) {
          if (body.status !== 'active' && body.status !== 'disabled') return problem(400, 'VALIDATION_FAILED', 'A memory can be active or paused.')
          memory.status = body.status
        }
        memory.updatedAt = new Date().toISOString()
        return HttpResponse.json(toMemory(db, memory))
      }),
    ),
    http.delete(
      `${BASE}/memories/:memoryId`,
      authed(({ params }) => (db.memories.delete(params.memoryId as string) ? new HttpResponse(null, { status: 204 }) : problem(404, 'NOT_FOUND'))),
    ),

    // ---------- Assistants ----------
    http.get(
      `${BASE}/assistants`,
      authed(() => {
        const all = [...db.assistants.values()]
        return HttpResponse.json([...all.filter((a) => a.builtIn), ...all.filter((a) => !a.builtIn).sort((a, b) => a.name.localeCompare(b.name))])
      }),
    ),
    http.post(
      `${BASE}/assistants`,
      authed(async ({ request }) => {
        const body = (await request.json()) as CreateAssistantRequest
        const invalid = checkAssistant({ ...body, name: body.name ?? '', instructions: body.instructions ?? '' })
        if (invalid) return invalid
        const at = new Date().toISOString()
        const assistant: Assistant = {
          id: uuid(),
          name: body.name.trim(),
          description: body.description?.trim() ?? '',
          instructions: body.instructions.trim(),
          defaultModelId: body.defaultModelId ?? null,
          allowedTools: body.allowedTools ?? [],
          builtIn: false,
          createdAt: at,
          updatedAt: at,
        }
        db.assistants.set(assistant.id, assistant)
        return HttpResponse.json(assistant, { status: 201 })
      }),
    ),
    http.get(
      `${BASE}/assistants/:assistantId`,
      authed(({ params }) => {
        const assistant = db.assistants.get(params.assistantId as string)
        return assistant ? HttpResponse.json(assistant) : problem(404, 'NOT_FOUND')
      }),
    ),
    http.patch(
      `${BASE}/assistants/:assistantId`,
      authed(async ({ params, request }) => {
        const assistant = db.assistants.get(params.assistantId as string)
        if (!assistant) return problem(404, 'NOT_FOUND')
        if (assistant.builtIn) return problem(403, 'FORBIDDEN', 'Built-in assistants can’t be changed. Duplicate it instead.')
        const body = (await request.json()) as UpdateAssistantRequest
        if (Object.keys(body).length === 0) return problem(400, 'VALIDATION_FAILED', 'Nothing to change.')
        const invalid = checkAssistant(body)
        if (invalid) return invalid
        Object.assign(assistant, body, { updatedAt: new Date().toISOString() })
        for (const key of ['name', 'description', 'instructions'] as const) assistant[key] = assistant[key].trim()
        return HttpResponse.json(assistant)
      }),
    ),
    http.delete(
      `${BASE}/assistants/:assistantId`,
      authed(({ params }) => {
        const assistant = db.assistants.get(params.assistantId as string)
        if (!assistant) return problem(404, 'NOT_FOUND')
        if (assistant.builtIn) return problem(403, 'FORBIDDEN', 'Built-in assistants can’t be deleted.')
        deleteAssistant(db, assistant.id)
        return new HttpResponse(null, { status: 204 })
      }),
    ),

    // ---------- Models ----------
    http.get(`${BASE}/models`, authed(() => HttpResponse.json(db.models))),
    http.get(`${BASE}/tools`, authed(() => HttpResponse.json(MOCK_TOOLS))),

    // ---------- Conversations ----------
    http.get(
      `${BASE}/conversations`,
      authed(({ request }) => {
        purgeExpiredTemporary(db)
        const url = new URL(request.url)
        const status = url.searchParams.get('status') ?? 'active'
        const projectId = url.searchParams.get('projectId')
        const limit = Math.min(Number(url.searchParams.get('limit') ?? 30), 100)
        const offset = Number(url.searchParams.get('cursor') ?? 0)
        const all = [...db.conversations.values()]
          .filter((c) => c.status === status && !c.isTemporary && (!projectId || c.projectId === projectId))
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        const items = all.slice(offset, offset + limit).map((c) => ({ ...c, preview: previewOf(c) }))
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
        if (body.projectId && !db.projects.has(body.projectId)) return problem(400, 'VALIDATION_FAILED', 'That project doesn’t exist.')
        const assistant = body.assistantId ? db.assistants.get(body.assistantId) : undefined
        if (body.assistantId && !assistant) return problem(400, 'VALIDATION_FAILED', 'That assistant doesn’t exist.')
        const modelId = body.modelId ?? assistant?.defaultModelId
        const conversation = createConversation(db, {
          ...(body.title ? { title: body.title } : {}),
          ...(modelId ? { defaultModelId: modelId } : {}),
          ...(assistant ? { assistantId: assistant.id } : {}),
          ...(body.projectId ? { projectId: body.projectId } : {}),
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
        if (body.projectId && !db.projects.has(body.projectId)) return problem(400, 'VALIDATION_FAILED', 'That project doesn’t exist.')
        if (body.assistantId && !db.assistants.has(body.assistantId)) return problem(400, 'VALIDATION_FAILED', 'That assistant doesn’t exist.')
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
        if (body.assistantId !== undefined) c.assistantId = body.assistantId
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

        const refused = tooLarge(model, body.text) ?? busy()
        if (refused) return refused

        const files = checkAttachments(body.attachmentIds ?? [], c.id)
        if (!Array.isArray(files)) return files
        for (const f of files) f.conversationId = c.id

        const parentMessageId = body.parentMessageId ?? c.activeLeafMessageId ?? null
        const user = insertMessage(db, {
          conversationId: c.id,
          parentMessageId,
          role: 'user',
          content: [
            ...files.map((f): AttachmentPart => ({ type: 'attachment', documentId: f.id, fileName: f.fileName, mimeType: f.mimeType, sizeBytes: f.sizeBytes })),
            { type: 'text', text: body.text },
          ],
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
        const refused = busy()
        if (refused) return refused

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
        const refused = tooLarge(model, body.text) ?? busy()
        if (refused) return refused

        const edited = insertMessage(db, {
          conversationId: c.id,
          parentMessageId: original.parentMessageId,
          role: 'user',
          content: [...original.content.filter((p) => p.type === 'attachment'), { type: 'text', text: body.text }],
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

    // ---------- Projects ----------
    http.get(`${BASE}/projects`, authed(() => HttpResponse.json([...db.projects.values()].sort((a, b) => a.name.localeCompare(b.name))))),
    http.post(
      `${BASE}/projects`,
      authed(async ({ request }) => {
        const body = (await request.json()) as CreateProjectRequest
        if (!body.name?.trim()) return problem(400, 'VALIDATION_FAILED', 'A project needs a name.')
        const at = new Date().toISOString()
        const project = { id: uuid(), name: body.name.trim(), instructions: body.instructions?.trim() ?? '', createdAt: at, updatedAt: at }
        db.projects.set(project.id, project)
        return HttpResponse.json(project, { status: 201 })
      }),
    ),
    http.get(
      `${BASE}/projects/:projectId`,
      authed(({ params }) => {
        const project = db.projects.get(params.projectId as string)
        return project ? HttpResponse.json(project) : problem(404, 'NOT_FOUND')
      }),
    ),
    http.patch(
      `${BASE}/projects/:projectId`,
      authed(async ({ params, request }) => {
        const project = db.projects.get(params.projectId as string)
        if (!project) return problem(404, 'NOT_FOUND')
        const body = (await request.json()) as UpdateProjectRequest
        if (Object.keys(body).length === 0) return problem(400, 'VALIDATION_FAILED', 'Nothing to change.')
        if (body.name !== undefined && !body.name.trim()) return problem(400, 'VALIDATION_FAILED', 'A project needs a name.')
        if (body.name !== undefined) project.name = body.name.trim()
        if (body.instructions !== undefined) project.instructions = body.instructions.trim()
        project.updatedAt = new Date().toISOString()
        return HttpResponse.json(project)
      }),
    ),
    http.delete(
      `${BASE}/projects/:projectId`,
      authed(({ params }) => {
        const id = params.projectId as string
        if (!db.projects.has(id)) return problem(404, 'NOT_FOUND')
        deleteProject(db, id)
        return new HttpResponse(null, { status: 204 })
      }),
    ),

    // ---------- Documents ----------
    http.get(
      `${BASE}/documents`,
      authed(({ request }) => {
        purgeUnsentAttachments(db)
        const projectId = new URL(request.url).searchParams.get('projectId')
        const listed = (d: StoredDocument) => {
          if (d.scope !== 'chat') return true
          const chat = d.conversationId ? db.conversations.get(d.conversationId) : undefined
          return !!chat && !chat.isTemporary
        }
        const items = [...db.documents.values()]
          .filter((d) => (projectId ? d.projectId === projectId : listed(d)))
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        return HttpResponse.json(items.map(current))
      }),
    ),
    http.post(
      `${BASE}/documents`,
      authed(async ({ request }) => {
        const form = await request.formData()
        const file = form.get('file')
        const projectId = (form.get('projectId') as string | null) || null
        const forChat = form.get('forChat') === 'true'
        const path = (form.get('path') as string | null) || null
        if (path !== null && !forChat && !validPath(path)) return problem(400, 'VALIDATION_FAILED', `The path inside the folder isn’t valid: ${path}`)
        if (forChat && projectId) return problem(400, 'VALIDATION_FAILED', 'A file belongs to a chat or a project, not both.')
        if (!(file instanceof File)) return problem(400, 'VALIDATION_FAILED', 'Choose a file to upload.')
        if (projectId && !db.projects.has(projectId)) return problem(400, 'VALIDATION_FAILED', 'That project doesn’t exist.')
        if (file.size === 0) return problem(400, 'VALIDATION_FAILED', 'This file is empty.')
        if (file.size > MAX_FILE_BYTES) return problem(413, 'FILE_TOO_LARGE', 'Files can be up to 25 MB.')
        const mimeType = detectType(file.name, new Uint8Array(await file.slice(0, 1024).arrayBuffer()))
        if (!mimeType) return problem(415, 'UNSUPPORTED_FILE_TYPE', 'Use a PDF, Markdown or text file.')
        const scope = forChat ? 'chat' : projectId ? 'project' : 'library'
        const fileName = path !== null && !forChat ? path.replaceAll('\\', '/').trim() : file.name
        if (!forChat && [...db.documents.values()].some((d) => d.scope === scope && d.projectId === projectId && d.fileName === fileName)) {
          return problem(409, 'CONFLICT', 'A file with this name is already here. Delete it first to replace it.')
        }
        const at = new Date().toISOString()
        const doc: StoredDocument = {
          id: uuid(),
          scope,
          projectId,
          conversationId: null,
          fileName,
          mimeType,
          sizeBytes: file.size,
          status: 'processing',
          stage: 'queued',
          progress: { percent: 0 },
          pageCount: mimeType === 'application/pdf' ? Math.max(1, Math.round(file.size / 30_000)) : null,
          chunkCount: null,
          errorCode: null,
          errorDetail: null,
          createdAt: at,
          updatedAt: at,
          job: null,
        }
        startProcessing(doc)
        db.documents.set(doc.id, doc)
        return HttpResponse.json(toDocument(doc), { status: 201 })
      }),
    ),
    // Before `:documentId`, because the first match wins.
    http.get(
      `${BASE}/documents/search`,
      authed(({ request }) => {
        const params = new URL(request.url).searchParams
        const q = (params.get('q') ?? '').trim()
        const limit = Number(params.get('limit') ?? 8)
        if (q.length < 2 || q.length > 500) return problem(400, 'VALIDATION_FAILED', 'Use between 2 and 500 characters.')
        if (!(limit >= 1 && limit <= 30)) return problem(400, 'VALIDATION_FAILED', 'The limit must be between 1 and 30.')
        const library = [...db.documents.values()].map(current).filter((d) => d.status === 'ready' && d.scope === 'library')
        return HttpResponse.json(searchPassages(library, q, limit, !getMockSettings().ollamaDown))
      }),
    ),
    http.get(
      `${BASE}/documents/:documentId`,
      authed(({ params }) => {
        const doc = db.documents.get(params.documentId as string)
        return doc ? HttpResponse.json(current(doc)) : problem(404, 'NOT_FOUND')
      }),
    ),
    http.delete(
      `${BASE}/documents/:documentId`,
      authed(({ params }) =>
        db.documents.delete(params.documentId as string) ? new HttpResponse(null, { status: 204 }) : problem(404, 'NOT_FOUND'),
      ),
    ),
    http.post(
      `${BASE}/documents/:documentId/reprocess`,
      authed(({ params }) => {
        const doc = db.documents.get(params.documentId as string)
        if (!doc) return problem(404, 'NOT_FOUND')
        current(doc)
        if (doc.status === 'processing') return problem(409, 'CONFLICT', 'This file is already being processed.')
        startProcessing(doc)
        return HttpResponse.json(toDocument(doc), { status: 202 })
      }),
    ),

    // ---------- Tools ----------
    http.post(
      `${BASE}/tool-executions/:executionId/approve`,
      authed(async ({ params, request }) => {
        const id = params.executionId as string
        const approval = engine.pendingApproval(id)
        if (!approval) return problem(409, 'CONFLICT', 'This approval is no longer pending.')
        const text = await request.text()
        const edited = (text ? (JSON.parse(text) as ApproveToolRequest) : {}).arguments
        if (edited) {
          const sameKeys = Object.keys(edited).sort().join() === Object.keys(approval.arguments).sort().join()
          const filled = Object.values(edited).every((v) => typeof v !== 'string' || v.trim() !== '')
          if (!sameKeys || !filled) return problem(400, 'VALIDATION_FAILED', 'Fill in every field.')
        }
        return engine.decide(id, 'approved', edited)
          ? new HttpResponse(null, { status: 204 })
          : problem(409, 'CONFLICT', 'This approval is no longer pending.')
      }),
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
