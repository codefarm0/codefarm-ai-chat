// @vitest-environment node
/**
 * Contract tests for the mock backend: every scenario's stream, and every REST response,
 * must validate against docs/api/openapi.yaml. This is F0's acceptance check and the same
 * suite of expectations the Spring Boot backend must meet in Phase C.
 */
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { applyEvent, initialAnswer, type AnswerState } from '@/api/accumulate'
import { SseParser, type RawSseEvent } from '@/api/sse'
import { isTerminalEvent, type GenerationEvent } from '@/api/types'
import { assertSchema, assertSseEvent } from '@/test/contract'
import { APPROVAL_ANSWER_APPROVED, APPROVAL_ANSWER_EXPIRED, APPROVAL_ANSWER_REJECTED, DOC_REFERENCE_ID, DOC_SCAN_ID, DOCUMENTS_ANSWER, MEMORY_OFF_ANSWER, MEMORY_SAVED_ANSWER, MEMORY_SECRET_ANSWER, MEMORY_TEMPORARY_ANSWER, PROJECT_INTERVIEW_ID, PROJECT_SPRING_ID, STREAM_ANSWER, TOOL_FAILED_ANSWER, TOOLS_ANSWER, TUTOR_ANSWER } from '../fixtures'
import { createMockBackend, type MockBackend } from '../handlers'
import { snapshot } from '../persist'
import { resetMockSettings, setMockSettings, type ScenarioId } from '../settings'
import { approvalScenario, scenarios } from './scenarios'

const API = 'http://localhost/api/v1'
let backend: MockBackend
const server = setupServer()

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
beforeEach(() => {
  backend = createMockBackend()
  server.resetHandlers(...backend.handlers)
  // Fast but not instant, so connections open before the scripted drop point.
  setMockSettings({ delayScale: 0.05, scenario: 'normal', ollamaDown: false })
})
afterEach(() => resetMockSettings())
afterAll(() => server.close())

// ---------- helpers ----------

async function json<T>(path: string, init?: RequestInit & { body?: string }): Promise<{ status: number; body: T }> {
  const res = await fetch(`${API}${path}`, { headers: { 'Content-Type': 'application/json' }, ...init })
  const text = await res.text()
  return { status: res.status, body: (text ? JSON.parse(text) : undefined) as T }
}

async function newConversation(): Promise<string> {
  const { body } = await json<{ id: string }>('/conversations', { method: 'POST', body: '{}' })
  return body.id
}

async function send(conversationId: string, text = 'Explain static membership', clientMessageId = crypto.randomUUID()) {
  return json<{ generationId: string; assistantMessageId: string; userMessageId: string }>(
    `/conversations/${conversationId}/messages`,
    { method: 'POST', body: JSON.stringify({ clientMessageId, text }) },
  )
}

/** Opens the event stream and lets a test read until a condition, keeping the connection. */
async function openStream(generationId: string, lastEventId?: number, via: 'header' | 'query' = 'header') {
  const query = lastEventId && via === 'query' ? `?lastEventId=${lastEventId}` : ''
  const res = await fetch(`${API}/generations/${generationId}/events${query}`, {
    headers: lastEventId && via === 'header' ? { 'Last-Event-ID': String(lastEventId) } : {},
  })
  expect(res.headers.get('content-type')).toContain('text/event-stream')
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader()
  const parser = new SseParser()
  const received: RawSseEvent[] = []
  let ended = false

  async function readUntil(done: (ev: RawSseEvent) => boolean): Promise<RawSseEvent[]> {
    const start = received.length
    for (;;) {
      const hit = received.slice(start).find(done)
      if (hit) return received.slice(start)
      if (ended) return received.slice(start)
      const { value, done: finished } = await reader.read()
      if (finished) ended = true
      else received.push(...parser.push(value))
    }
  }

  return {
    received,
    readUntil,
    readToEnd: () => readUntil(() => false),
    get ended() {
      return ended
    },
    close: () => reader.cancel(),
  }
}

function fold(events: RawSseEvent[], state: AnswerState = initialAnswer()) {
  return events.reduce(
    (s, ev) => applyEvent(s, { id: Number(ev.id), event: ev.event, data: JSON.parse(ev.data) } as GenerationEvent),
    state,
  )
}

const textOf = (s: AnswerState) => s.content.filter((p) => p.type === 'text').map((p) => p.text).join('')

function assertWellFormedStream(events: RawSseEvent[]) {
  events.forEach(assertSseEvent)
  const ids = events.map((e) => Number(e.id))
  expect(ids).toEqual(ids.map((_, i) => i + 1)) // 1..n, no gaps, no repeats
  expect(isTerminalEvent(events.at(-1)!.event)).toBe(true)
  expect(events.filter((e) => isTerminalEvent(e.event))).toHaveLength(1)
}

// ---------- tests ----------

describe('every scenario streams events that match the contract', () => {
  const cases: Array<[ScenarioId, string, string | null]> = [
    ['normal', 'generation_completed', STREAM_ANSWER],
    ['reasoning', 'generation_completed', STREAM_ANSWER],
    ['queued', 'generation_completed', STREAM_ANSWER],
    ['slow_first_token', 'generation_completed', STREAM_ANSWER],
    ['tools', 'generation_completed', TOOLS_ANSWER],
    ['documents', 'generation_completed', DOCUMENTS_ANSWER],
    ['tool_failed', 'generation_completed', TOOL_FAILED_ANSWER],
    ['truncated', 'generation_completed', STREAM_ANSWER],
    ['length', 'generation_completed', null],
    ['interrupted', 'generation_failed', null],
    ['model_unavailable', 'generation_failed', null],
  ]

  it.each(cases)('%s', async (scenario, terminal, expectedText) => {
    setMockSettings({ scenario })
    const id = await newConversation()
    const { status, body } = await send(id)
    expect(status).toBe(202)
    assertSchema('SendMessageAccepted', body)

    const stream = await openStream(body.generationId)
    const events = await stream.readToEnd()
    assertWellFormedStream(events)
    expect(events.at(-1)!.event).toBe(terminal)

    const answer = fold(events)
    if (expectedText) expect(textOf(answer)).toBe(expectedText)
    if (scenario === 'reasoning') expect(answer.content[0]?.type).toBe('reasoning')
    if (scenario === 'queued') expect(events.some((e) => e.event === 'generation_queued' && JSON.parse(e.data).position === 1)).toBe(true)
    if (scenario === 'tools') expect(answer.content.filter((p) => p.type === 'citation')).toHaveLength(2)
    if (scenario === 'length') expect(answer.finishReason).toBe('length')
    if (scenario === 'interrupted') expect(answer.status).toBe('interrupted')

    // The stored message matches what was streamed, and the thread validates.
    const thread = await json<{ messages: Array<{ id: string; status: string; content: unknown[] }> }>(`/conversations/${id}/messages`)
    assertSchema('MessageThread', thread.body)
    const stored = thread.body.messages.at(-1)!
    expect(stored.id).toBe(body.assistantMessageId)
    expect(stored.content).toEqual(answer.content)

    const generation = await json<{ status: string }>(`/generations/${body.generationId}`)
    assertSchema('Generation', generation.body)
    expect(generation.body.status).toBe(answer.status)
  })
})

describe('resume from the last event id', () => {
  it.each(['header', 'query'] as const)('replays only missed events after a disconnect (via %s)', async (via) => {
    const id = await newConversation()
    const { body } = await send(id)

    const first = await openStream(body.generationId)
    const firstEvents = await first.readUntil((e) => Number(e.id) >= 10)
    const lastSeen = Number(firstEvents.at(-1)!.id)
    await first.close()

    const second = await openStream(body.generationId, lastSeen, via)
    const rest = await second.readToEnd()
    expect(Number(rest[0]!.id)).toBe(lastSeen + 1)

    const all = [...firstEvents, ...rest]
    assertWellFormedStream(all)
    expect(textOf(fold(all))).toBe(STREAM_ANSWER)
  })

  it('a dropped connection closes the stream while the generation keeps going', async () => {
    setMockSettings({ scenario: 'drop_connection' })
    const id = await newConversation()
    const { body } = await send(id)

    const first = await openStream(body.generationId)
    const before = await first.readToEnd()
    expect(first.ended).toBe(true)
    expect(before.some((e) => isTerminalEvent(e.event))).toBe(false)

    const second = await openStream(body.generationId, Number(before.at(-1)!.id))
    const after = await second.readToEnd()
    const all = [...before, ...after]
    assertWellFormedStream(all)
    expect(textOf(fold(all))).toBe(STREAM_ANSWER)
  })

  it('a fresh connection without Last-Event-ID replays from the start', async () => {
    const id = await newConversation()
    const { body } = await send(id)
    const events = await (await openStream(body.generationId)).readToEnd()
    const replay = await (await openStream(body.generationId)).readToEnd()
    expect(replay).toEqual(events)
  })

  it('a generation with no buffer sends one terminal event', async () => {
    const conversations = await json<{ items: Array<{ id: string; title: string }> }>('/conversations')
    const kafka = conversations.body.items.find((c) => c.title === 'Kafka consumer rebalancing')!
    const thread = await json<{ messages: Array<{ generationId: string | null }> }>(`/conversations/${kafka.id}/messages`)
    const seeded = thread.body.messages.at(-1)!.generationId!
    const events = await (await openStream(seeded)).readToEnd()
    expect(events.map((e) => e.event)).toEqual(['generation_completed'])
    events.forEach(assertSseEvent)
  })
})

describe('cancel', () => {
  it('stops the stream, keeps partial text, and rejects a second cancel', async () => {
    const id = await newConversation()
    const { body } = await send(id)
    const stream = await openStream(body.generationId)
    await stream.readUntil((e) => Number(e.id) >= 8)

    const cancel = await json(`/generations/${body.generationId}/cancel`, { method: 'POST' })
    expect(cancel.status).toBe(202)
    assertSchema('Generation', cancel.body)

    await stream.readToEnd()
    const all = stream.received
    assertWellFormedStream(all)
    expect(all.at(-1)!.event).toBe('generation_cancelled')

    const partial = textOf(fold(all))
    expect(partial.length).toBeGreaterThan(0)
    expect(partial.length).toBeLessThan(STREAM_ANSWER.length)

    const thread = await json<{ messages: Array<{ status: string }> }>(`/conversations/${id}/messages`)
    expect(thread.body.messages.at(-1)!.status).toBe('cancelled')

    const again = await json<{ code: string }>(`/generations/${body.generationId}/cancel`, { method: 'POST' })
    expect(again.status).toBe(409)
    assertSchema('ProblemDetails', again.body)
    expect(again.body.code).toBe('GENERATION_ENDED')
  })
})

describe('tool approval', () => {
  async function runApproval(decide: 'approve' | 'reject' | null) {
    setMockSettings({ scenario: 'approval' })
    const id = await newConversation()
    const { body } = await send(id)
    const stream = await openStream(body.generationId)
    const upTo = await stream.readUntil((e) => e.event === 'tool_approval_required')
    const request = JSON.parse(upTo.at(-1)!.data) as { executionId: string }

    const generation = await json<{ status: string }>(`/generations/${body.generationId}`)
    expect(generation.body.status).toBe('awaiting_approval')

    if (decide) {
      const res = await fetch(`${API}/tool-executions/${request.executionId}/${decide}`, { method: 'POST' })
      expect(res.status).toBe(204)
    }
    await stream.readToEnd()
    assertWellFormedStream(stream.received)
    const answer = fold(stream.received)
    const tool = answer.content.find((p) => p.type === 'tool_call')!
    return { answer, tool, executionId: request.executionId }
  }

  it('approve runs the tool and continues', async () => {
    const { answer, tool, executionId } = await runApproval('approve')
    expect(tool.status).toBe('succeeded')
    expect(textOf(answer)).toBe(APPROVAL_ANSWER_APPROVED)
    const late = await fetch(`${API}/tool-executions/${executionId}/approve`, { method: 'POST' })
    expect(late.status).toBe(409)
  })

  it('reject tells the model and it answers without the tool', async () => {
    const { answer, tool } = await runApproval('reject')
    expect(tool.status).toBe('rejected')
    expect(textOf(answer)).toBe(APPROVAL_ANSWER_REJECTED)
  })

  it('an unanswered approval expires', async () => {
    const original = scenarios.approval
    scenarios.approval = approvalScenario(30)
    try {
      const { answer, tool } = await runApproval(null)
      expect(tool.status).toBe('expired')
      expect(textOf(answer)).toBe(APPROVAL_ANSWER_EXPIRED)
    } finally {
      scenarios.approval = original
    }
  })
})

describe('send rules', () => {
  it('a repeated clientMessageId returns the original generation', async () => {
    const id = await newConversation()
    const clientMessageId = crypto.randomUUID()
    const a = await send(id, 'hello', clientMessageId)
    const b = await send(id, 'hello', clientMessageId)
    expect(b.status).toBe(202)
    expect(b.body).toEqual(a.body)
    const thread = await json<{ messages: unknown[] }>(`/conversations/${id}/messages`)
    expect(thread.body.messages).toHaveLength(2)
  })

  it('rejects a second send while a generation is active', async () => {
    const id = await newConversation()
    await send(id)
    const second = await send(id)
    expect(second.status).toBe(409)
    assertSchema('ProblemDetails', second.body)
    expect((second.body as unknown as { code: string }).code).toBe('GENERATION_ACTIVE')
  })

  it('rejects a message larger than the context window with 413', async () => {
    const id = await newConversation()
    const res = await send(id, 'x'.repeat(4 * 18_000))
    expect(res.status).toBe(413)
    assertSchema('ProblemDetails', res.body)
    expect((res.body as unknown as { code: string; detail: string }).detail).toMatch(/18K tokens/)
  })

  it('refuses a send with 503 when the model queue is full, and saves nothing', async () => {
    setMockSettings({ scenario: 'model_busy' })
    const id = await newConversation()
    const res = await send(id)
    expect(res.status).toBe(503)
    assertSchema('ProblemDetails', res.body)
    expect((res.body as unknown as { code: string }).code).toBe('MODEL_BUSY')
    expect((await json<{ messages: unknown[] }>(`/conversations/${id}/messages`)).body.messages).toEqual([])
  })

  it('Ollama down fails the generation with a retryable MODEL_UNAVAILABLE', async () => {
    setMockSettings({ ollamaDown: true })
    const health = await json('/health')
    assertSchema('Health', health.body)
    expect((health.body as { status: string }).status).toBe('degraded')

    const id = await newConversation()
    const { body } = await send(id)
    const events = await (await openStream(body.generationId)).readToEnd()
    assertWellFormedStream(events)
    const failed = JSON.parse(events.at(-1)!.data) as { code: string; retryable: boolean }
    expect(failed).toMatchObject({ code: 'MODEL_UNAVAILABLE', retryable: true })
  })
})

describe('REST responses match the contract', () => {
  it('lists, gets, updates and deletes conversations', async () => {
    const list = await json<{ items: Array<{ id: string }> }>('/conversations')
    assertSchema('ConversationPage', list.body)
    expect(list.body.items.length).toBeGreaterThanOrEqual(5)

    const first = list.body.items[0]!.id
    assertSchema('Conversation', (await json(`/conversations/${first}`)).body)
    assertSchema('MessageThread', (await json(`/conversations/${first}/messages`)).body)

    const renamed = await json<{ title: string; titleSource: string }>(`/conversations/${first}`, {
      method: 'PATCH',
      body: JSON.stringify({ title: 'Renamed' }),
    })
    assertSchema('Conversation', renamed.body)
    expect(renamed.body).toMatchObject({ title: 'Renamed', titleSource: 'user' })

    expect((await fetch(`${API}/conversations/${first}`, { method: 'DELETE' })).status).toBe(204)
    const missing = await json(`/conversations/${first}`)
    expect(missing.status).toBe(404)
    assertSchema('ProblemDetails', missing.body)
  })

  it('seeded thread exposes two versions of the answer', async () => {
    const list = await json<{ items: Array<{ id: string; title: string }> }>('/conversations')
    const kafka = list.body.items.find((c) => c.title === 'Kafka consumer rebalancing')!
    const thread = await json<{ messages: Array<{ siblings: { ids: string[]; index: number } }> }>(`/conversations/${kafka.id}/messages`)
    expect(thread.body.messages).toHaveLength(2)
    expect(thread.body.messages[1]!.siblings).toMatchObject({ index: 1 })
    expect(thread.body.messages[1]!.siblings.ids).toHaveLength(2)
  })

  it('models, current user and auth', async () => {
    const models = await json<unknown[]>('/models')
    models.body.forEach((m) => assertSchema('Model', m))
    const tools = await json<Array<{ source: string; name: string }>>('/tools')
    tools.body.forEach((t) => assertSchema('ToolInfo', t))
    expect(tools.body.filter((t) => t.source === 'mcp').map((t) => t.name)).toEqual(['time__get_current_time', 'time__convert_time'])
    assertSchema('User', (await json('/auth/me')).body)

    expect((await fetch(`${API}/auth/logout`, { method: 'POST' })).status).toBe(204)
    const me = await json('/auth/me')
    expect(me.status).toBe(401)
    assertSchema('ProblemDetails', me.body)

    const bad = await json('/auth/login', { method: 'POST', body: JSON.stringify({ email: 'a@b.co', password: 'wrong' }) })
    expect(bad.status).toBe(401)
    const ok = await json('/auth/login', { method: 'POST', body: JSON.stringify({ email: 'a@b.co', password: 'secret' }) })
    expect(ok.status).toBe(200)
    assertSchema('User', ok.body)
  })
})

describe('regenerate (Retry)', () => {
  it('starts a new sibling answer to the same user message', async () => {
    const id = await newConversation()
    const { body: first } = await send(id)
    await (await openStream(first.generationId)).readToEnd()

    const res = await json<{ userMessageId: string; assistantMessageId: string; generationId: string }>(
      `/messages/${first.assistantMessageId}/regenerate`,
      { method: 'POST', body: '{}' },
    )
    expect(res.status).toBe(202)
    assertSchema('SendMessageAccepted', res.body)
    expect(res.body.userMessageId).toBe(first.userMessageId)

    const events = await (await openStream(res.body.generationId)).readToEnd()
    assertWellFormedStream(events)
    expect(textOf(fold(events))).toBe(STREAM_ANSWER)

    const thread = await json<{ activeLeafMessageId: string; messages: Array<{ id: string; siblings: { ids: string[] } }> }>(
      `/conversations/${id}/messages`,
    )
    assertSchema('MessageThread', thread.body)
    expect(thread.body.activeLeafMessageId).toBe(res.body.assistantMessageId)
    expect(thread.body.messages).toHaveLength(2)
    expect(thread.body.messages[1]!.siblings.ids).toEqual([first.assistantMessageId, res.body.assistantMessageId])
  })

  it('rejects a user message, an unknown id, and a second active generation', async () => {
    const id = await newConversation()
    const { body } = await send(id)

    const active = await json(`/messages/${body.assistantMessageId}/regenerate`, { method: 'POST' })
    expect(active.status).toBe(409)
    assertSchema('ProblemDetails', active.body)

    const user = await json(`/messages/${body.userMessageId}/regenerate`, { method: 'POST' })
    expect(user.status).toBe(400)
    const missing = await json(`/messages/${crypto.randomUUID()}/regenerate`, { method: 'POST' })
    expect(missing.status).toBe(404)
  })
})

describe('the mock survives a page refresh', () => {
  /** What the browser does: save, lose memory, restore into a new backend. */
  function reload(from: MockBackend): MockBackend {
    const saved = structuredClone(snapshot(from.db, from.engine))
    for (const id of from.engine.runs.keys()) from.engine.cancel(id)
    const next = createMockBackend({ restore: saved })
    server.resetHandlers(...next.handlers)
    return next
  }

  it('resumes a running generation with nothing lost or repeated', async () => {
    const id = await newConversation()
    const { body } = await send(id)
    const first = await openStream(body.generationId)
    const before = await first.readUntil((e) => Number(e.id) >= 10)
    await first.close()

    backend = reload(backend)
    const lastSeen = Number(before.at(-1)!.id)
    const after = await (await openStream(body.generationId, lastSeen, 'query')).readToEnd()
    expect(Number(after[0]!.id)).toBe(lastSeen + 1)

    const all = [...before, ...after]
    assertWellFormedStream(all)
    expect(textOf(fold(all))).toBe(STREAM_ANSWER)
  })

  it('resumes a generation that is waiting for approval, with the same execution id', async () => {
    setMockSettings({ scenario: 'approval' })
    const id = await newConversation()
    const { body } = await send(id)
    const first = await openStream(body.generationId)
    const before = await first.readUntil((e) => e.event === 'tool_approval_required')
    const executionId = JSON.parse(before.at(-1)!.data).executionId as string
    await first.close()

    backend = reload(backend)
    expect((await fetch(`${API}/tool-executions/${executionId}/approve`, { method: 'POST' })).status).toBe(204)
    const after = await (await openStream(body.generationId, Number(before.at(-1)!.id))).readToEnd()
    const all = [...before, ...after]
    assertWellFormedStream(all)
    expect(textOf(fold(all))).toBe(APPROVAL_ANSWER_APPROVED)
  })

  it('marks an active generation with nothing saved to resume from as interrupted', async () => {
    const id = await newConversation()
    const { body } = await send(id)
    const saved = structuredClone(snapshot(backend.db, backend.engine))
    saved.runs = []
    backend.engine.cancel(body.generationId)

    const next = createMockBackend({ restore: saved })
    server.resetHandlers(...next.handlers)
    const generation = await json<{ status: string; errorCode: string }>(`/generations/${body.generationId}`)
    assertSchema('Generation', generation.body)
    expect(generation.body).toMatchObject({ status: 'interrupted', errorCode: 'INTERRUPTED' })
    const events = await (await openStream(body.generationId)).readToEnd()
    expect(events.map((e) => e.event)).toEqual(['generation_failed'])
  })
})

// ---------- F2: chat experience ----------

type Thread = {
  activeLeafMessageId: string
  messages: Array<{ id: string; role: string; feedback: string | null; content: Array<{ type: string; text?: string }>; siblings: { ids: string[]; index: number } }>
}

async function conversationByTitle(title: string) {
  const list = await json<{ items: Array<{ id: string; title: string }> }>('/conversations')
  return list.body.items.find((c) => c.title === title)!.id
}

describe('conversation management (F2)', () => {
  it('archives, lists archived, restores, and changes the model', async () => {
    const id = await conversationByTitle('Spring AI tool-calling loop')
    const archived = await json(`/conversations/${id}`, { method: 'PATCH', body: JSON.stringify({ status: 'archived' }) })
    assertSchema('Conversation', archived.body)

    const active = await json<{ items: Array<{ id: string }> }>('/conversations')
    expect(active.body.items.some((c) => c.id === id)).toBe(false)
    const list = await json<{ items: Array<{ id: string }> }>('/conversations?status=archived')
    assertSchema('ConversationPage', list.body)
    expect(list.body.items.map((c) => c.id)).toEqual([id])

    await json(`/conversations/${id}`, { method: 'PATCH', body: JSON.stringify({ status: 'active' }) })
    const model = await json<{ defaultModelId: string }>(`/conversations/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ defaultModelId: 'mistral' }),
    })
    expect(model.body.defaultModelId).toBe('mistral')
  })

  it('rejects an unknown model, an empty name and an empty patch', async () => {
    const id = await conversationByTitle('Spring AI tool-calling loop')
    const model = await json(`/conversations/${id}`, { method: 'PATCH', body: JSON.stringify({ defaultModelId: 'gpt-9' }) })
    expect(model.status).toBe(400)
    assertSchema('ProblemDetails', model.body)
    expect(model.body).toMatchObject({ code: 'MODEL_NOT_FOUND' })
    expect((await json(`/conversations/${id}`, { method: 'PATCH', body: JSON.stringify({ title: '  ' }) })).status).toBe(400)
    expect((await json(`/conversations/${id}`, { method: 'PATCH', body: '{}' })).status).toBe(400)
  })

  it('deleting a conversation removes its generations too', async () => {
    const id = await newConversation()
    const { body } = await send(id)
    await (await openStream(body.generationId)).readToEnd()
    expect((await fetch(`${API}/conversations/${id}`, { method: 'DELETE' })).status).toBe(204)
    expect((await json(`/generations/${body.generationId}`)).status).toBe(404)
  })
})

describe('search (F2)', () => {
  it('finds text inside messages on any branch, with a snippet', async () => {
    const res = await json<{ items: Array<{ conversation: { title: string }; snippet: string; messageId: string | null }> }>(
      '/conversations/search?q=group.instance.id',
    )
    expect(res.status).toBe(200)
    assertSchema('ConversationSearchResult', res.body)
    expect(res.body.items.map((h) => h.conversation.title)).toEqual(['Kafka consumer rebalancing'])
    expect(res.body.items[0]!.snippet).toContain('group.instance.id')
    expect(res.body.items[0]!.messageId).not.toBeNull()
  })

  it('matches a title, needs every word, and skips temporary chats', async () => {
    const title = await json<{ items: Array<{ conversation: { title: string }; messageId: string | null }> }>('/conversations/search?q=parking')
    expect(title.body.items[0]!.conversation.title).toBe('LLD: parking lot design')

    const none = await json<{ items: unknown[] }>('/conversations/search?q=parking%20kafka')
    expect(none.body.items).toEqual([])

    const temp = await json<{ id: string }>('/conversations', { method: 'POST', body: JSON.stringify({ isTemporary: true }) })
    await (await openStream((await send(temp.body.id, 'zebra crossing question')).body.generationId)).readToEnd()
    const hidden = await json<{ items: unknown[] }>('/conversations/search?q=zebra')
    expect(hidden.body.items).toEqual([])
    const listed = await json<{ items: Array<{ id: string }> }>('/conversations')
    expect(listed.body.items.some((c) => c.id === temp.body.id)).toBe(false)
  })

  it('rejects a query shorter than 2 characters', async () => {
    const res = await json('/conversations/search?q=k')
    expect(res.status).toBe(400)
    assertSchema('ProblemDetails', res.body)
  })
})

describe('export (F2)', () => {
  it('exports the active thread as Markdown and as JSON', async () => {
    const id = await conversationByTitle('Kafka consumer rebalancing')
    const md = await fetch(`${API}/conversations/${id}/export?format=markdown`)
    expect(md.status).toBe(200)
    expect(md.headers.get('content-type')).toContain('text/markdown')
    expect(md.headers.get('content-disposition')).toContain('kafka-consumer-rebalancing.md')
    const text = await md.text()
    expect(text).toMatch(/^# Kafka consumer rebalancing\n/)
    expect(text).toContain('## You')
    expect(text).toContain('## Codefarm AI (deepseek-r1)')
    expect(text).not.toContain('The user is on Spring Boot') // reasoning is not exported

    const res = await json<{ messages: unknown[] }>(`/conversations/${id}/export?format=json`)
    assertSchema('ConversationExport', res.body)
    expect(res.body.messages).toHaveLength(2)
    expect((await json(`/conversations/${crypto.randomUUID()}/export`)).status).toBe(404)
  })
})

describe('branches: regenerate, edit and switch (F2)', () => {
  it('switching to an earlier answer version persists and shows that branch', async () => {
    const id = await conversationByTitle('Kafka consumer rebalancing')
    const before = await json<Thread>(`/conversations/${id}/messages`)
    const [v1, v2] = before.body.messages[1]!.siblings.ids

    const res = await json<Thread>(`/conversations/${id}/active-leaf`, { method: 'PUT', body: JSON.stringify({ messageId: v1 }) })
    expect(res.status).toBe(200)
    assertSchema('MessageThread', res.body)
    expect(res.body.activeLeafMessageId).toBe(v1)
    expect(res.body.messages[1]!.siblings).toEqual({ ids: [v1, v2], index: 0 })

    const reread = await json<Thread>(`/conversations/${id}/messages`)
    expect(reread.body.activeLeafMessageId).toBe(v1)
  })

  it('switching to a user message lands on its newest follow-up', async () => {
    const id = await newConversation()
    const first = (await send(id, 'First question')).body
    await (await openStream(first.generationId)).readToEnd()
    const edit = await json<{ userMessageId: string; assistantMessageId: string; generationId: string }>(
      `/messages/${first.userMessageId}/edit`,
      { method: 'POST', body: JSON.stringify({ clientMessageId: crypto.randomUUID(), text: 'Edited question' }) },
    )
    await (await openStream(edit.body.generationId)).readToEnd()

    const back = await json<Thread>(`/conversations/${id}/active-leaf`, {
      method: 'PUT',
      body: JSON.stringify({ messageId: first.userMessageId }),
    })
    expect(back.body.activeLeafMessageId).toBe(first.assistantMessageId)
    expect(back.body.messages.map((m) => m.content[0]?.text ?? '')[0]).toBe('First question')
  })

  it('edit makes a new user version with its own answer and keeps the original', async () => {
    const id = await newConversation()
    const first = (await send(id, 'Original question')).body
    await (await openStream(first.generationId)).readToEnd()

    const res = await json<{ userMessageId: string; assistantMessageId: string; generationId: string }>(
      `/messages/${first.userMessageId}/edit`,
      { method: 'POST', body: JSON.stringify({ clientMessageId: crypto.randomUUID(), text: 'Edited question' }) },
    )
    expect(res.status).toBe(202)
    assertSchema('SendMessageAccepted', res.body)
    const events = await (await openStream(res.body.generationId)).readToEnd()
    assertWellFormedStream(events)

    const thread = await json<Thread>(`/conversations/${id}/messages`)
    expect(thread.body.messages).toHaveLength(2)
    expect(thread.body.messages[0]!.content[0]!.text).toBe('Edited question')
    expect(thread.body.messages[0]!.siblings).toEqual({ ids: [first.userMessageId, res.body.userMessageId], index: 1 })
    expect(thread.body.activeLeafMessageId).toBe(res.body.assistantMessageId)
  })

  it('edit rejects an answer, empty text, an active generation, and is idempotent', async () => {
    const id = await newConversation()
    const first = (await send(id)).body
    const clientMessageId = crypto.randomUUID()
    const busy = await json(`/messages/${first.userMessageId}/edit`, { method: 'POST', body: JSON.stringify({ clientMessageId, text: 'x' }) })
    expect(busy.status).toBe(409)
    await (await openStream(first.generationId)).readToEnd()

    const answer = await json(`/messages/${first.assistantMessageId}/edit`, {
      method: 'POST',
      body: JSON.stringify({ clientMessageId: crypto.randomUUID(), text: 'x' }),
    })
    expect(answer.status).toBe(400)
    const empty = await json(`/messages/${first.userMessageId}/edit`, {
      method: 'POST',
      body: JSON.stringify({ clientMessageId: crypto.randomUUID(), text: ' ' }),
    })
    expect(empty.status).toBe(400)

    const once = await json<{ generationId: string }>(`/messages/${first.userMessageId}/edit`, { method: 'POST', body: JSON.stringify({ clientMessageId, text: 'y' }) })
    const twice = await json<{ generationId: string }>(`/messages/${first.userMessageId}/edit`, { method: 'POST', body: JSON.stringify({ clientMessageId, text: 'y' }) })
    expect(twice.body.generationId).toBe(once.body.generationId)
  })

  it('switching branch is refused while an answer is generating', async () => {
    const id = await newConversation()
    const { body } = await send(id)
    const res = await json(`/conversations/${id}/active-leaf`, { method: 'PUT', body: JSON.stringify({ messageId: body.userMessageId }) })
    expect(res.status).toBe(409)
    const other = await conversationByTitle('Kafka consumer rebalancing')
    const otherThread = await json<Thread>(`/conversations/${other}/messages`)
    const foreign = await json(`/conversations/${id}/active-leaf`, {
      method: 'PUT',
      body: JSON.stringify({ messageId: otherThread.body.messages[0]!.id }),
    })
    expect(foreign.status).toBe(400)
  })

  it('regenerate uses the model it is given', async () => {
    const id = await newConversation()
    const first = (await send(id)).body
    await (await openStream(first.generationId)).readToEnd()
    const res = await json<{ generationId: string }>(`/messages/${first.assistantMessageId}/regenerate`, {
      method: 'POST',
      body: JSON.stringify({ modelId: 'mistral' }),
    })
    const events = await (await openStream(res.body.generationId)).readToEnd()
    expect(JSON.parse(events.find((e) => e.event === 'generation_started')!.data).modelId).toBe('mistral')
    expect((await json<{ modelId: string }>(`/generations/${res.body.generationId}`)).body.modelId).toBe('mistral')
  })
})

describe('feedback (F2)', () => {
  it('sets, changes and clears a rating on an answer only', async () => {
    const id = await conversationByTitle('Kafka consumer rebalancing')
    const thread = await json<Thread>(`/conversations/${id}/messages`)
    const [question, answer] = thread.body.messages

    const up = await json<{ feedback: string | null }>(`/messages/${answer!.id}/feedback`, { method: 'PUT', body: JSON.stringify({ rating: 'up' }) })
    expect(up.status).toBe(200)
    assertSchema('Message', up.body)
    expect(up.body.feedback).toBe('up')
    const cleared = await json<{ feedback: string | null }>(`/messages/${answer!.id}/feedback`, { method: 'PUT', body: JSON.stringify({ rating: null }) })
    expect(cleared.body.feedback).toBeNull()

    expect((await json(`/messages/${question!.id}/feedback`, { method: 'PUT', body: JSON.stringify({ rating: 'up' }) })).status).toBe(400)
    expect((await json(`/messages/${answer!.id}/feedback`, { method: 'PUT', body: JSON.stringify({ rating: 'meh' }) })).status).toBe(400)
  })
})

describe('auth (F2)', () => {
  it('register validates, then signs in', async () => {
    const short = await json('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email: 'new@codefarm.local', password: 'short', displayName: 'New' }),
    })
    expect(short.status).toBe(400)
    assertSchema('ProblemDetails', short.body)
    const taken = await json('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email: 'taken@codefarm.local', password: 'long enough password', displayName: 'New' }),
    })
    expect(taken.status).toBe(409)
    const ok = await json('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email: 'new@codefarm.local', password: 'long enough password', displayName: 'New Person' }),
    })
    expect(ok.status).toBe(201)
    assertSchema('User', ok.body)
    expect(ok.body).toMatchObject({ displayName: 'New Person' })
  })

  it('every endpoint needs a session once signed out', async () => {
    await fetch(`${API}/auth/logout`, { method: 'POST' })
    for (const path of ['/conversations', '/conversations/search?q=kafka', '/models', '/tools']) {
      const res = await json(path)
      expect(res.status).toBe(401)
      assertSchema('ProblemDetails', res.body)
    }
  })
})

describe('projects (F3)', () => {
  it('lists, creates, updates and validates', async () => {
    const list = await json<Array<{ name: string }>>('/projects')
    list.body.forEach((p) => assertSchema('Project', p))
    expect(list.body.map((p) => p.name)).toEqual(['Interview prep', 'Spring AI deep dive'])

    const created = await json<{ id: string }>('/projects', { method: 'POST', body: JSON.stringify({ name: ' Kafka ' }) })
    expect(created.status).toBe(201)
    assertSchema('Project', created.body)
    expect(created.body).toMatchObject({ name: 'Kafka', instructions: '' })

    const path = `/projects/${created.body.id}`
    const patched = await json('' + path, { method: 'PATCH', body: JSON.stringify({ instructions: 'Use Java 25.' }) })
    expect(patched.body).toMatchObject({ name: 'Kafka', instructions: 'Use Java 25.' })

    for (const [p, init, status] of [
      ['/projects', { method: 'POST', body: '{"name":" "}' }, 400],
      [path, { method: 'PATCH', body: '{}' }, 400],
      [path, { method: 'PATCH', body: '{"name":""}' }, 400],
      [`/projects/${crypto.randomUUID()}`, {}, 404],
    ] as const) {
      const res = await json(p, init)
      expect(res.status).toBe(status)
      assertSchema('ProblemDetails', res.body)
    }
  })

  it('filters chats by project, with a preview, and rejects an unknown project', async () => {
    const page = await json<{ items: Array<{ projectId: string; preview: string }> }>(`/conversations?projectId=${PROJECT_SPRING_ID}`)
    assertSchema('ConversationPage', page.body)
    expect(page.body.items).toHaveLength(4)
    expect(page.body.items.every((c) => c.projectId === PROJECT_SPRING_ID && c.preview.length > 0)).toBe(true)

    const created = await json<{ projectId: string }>('/conversations', { method: 'POST', body: JSON.stringify({ projectId: PROJECT_INTERVIEW_ID }) })
    expect(created.body.projectId).toBe(PROJECT_INTERVIEW_ID)
    const bad = await json('/conversations', { method: 'POST', body: JSON.stringify({ projectId: crypto.randomUUID() }) })
    expect(bad.status).toBe(400)
  })

  it('deleting a project keeps its chats and files', async () => {
    const before = [backend.db.conversations.size, backend.db.documents.size]
    expect((await json(`/projects/${PROJECT_SPRING_ID}`, { method: 'DELETE' })).status).toBe(204)
    expect([backend.db.conversations.size, backend.db.documents.size]).toEqual(before)
    const doc = await json<{ projectId: string | null }>(`/documents/${DOC_REFERENCE_ID}`)
    expect(doc.body.projectId).toBeNull()
  })
})

describe('documents (F3)', () => {
  type Doc = { id: string; status: string; errorCode: string | null; chunkCount: number | null; fileName: string }

  async function upload(name: string, content: BlobPart, projectId: string | null = PROJECT_INTERVIEW_ID) {
    const form = new FormData()
    form.set('file', new File([content], name))
    if (projectId) form.set('projectId', projectId)
    const res = await fetch(`${API}/documents`, { method: 'POST', body: form })
    return { status: res.status, body: (await res.json()) as Doc & { code?: string } }
  }

  /** Polls like the UI does, checking every intermediate state against the contract. */
  async function settle(id: string) {
    const seen = new Set<string>()
    for (;;) {
      const { body } = await json<Doc & { stage: string | null }>(`/documents/${id}`)
      assertSchema('Document', body)
      seen.add(body.stage ?? body.status)
      if (body.status !== 'processing') return { doc: body, seen }
    }
  }

  it('seeds every status on the mockup', async () => {
    const { body } = await json<Doc[]>(`/documents?projectId=${PROJECT_SPRING_ID}`)
    body.forEach((d) => assertSchema('Document', d))
    expect(new Set(body.map((d) => d.status))).toEqual(new Set(['ready', 'processing', 'failed']))
  })

  it('an upload goes through its stages to ready', async () => {
    setMockSettings({ delayScale: 0.1 })
    const { status, body } = await upload('notes.md', '# Notes')
    expect(status).toBe(201)
    assertSchema('Document', body)
    const { doc, seen } = await settle(body.id)
    expect(doc).toMatchObject({ status: 'ready', chunkCount: 1 })
    for (const stage of ['extracting', 'embedding', 'ready']) expect(seen).toContain(stage)
  })

  it('a scan fails with a reason, and Retry runs it again', async () => {
    const retried = await json(`/documents/${DOC_SCAN_ID}/reprocess`, { method: 'POST' })
    expect(retried.status).toBe(202)
    assertSchema('Document', retried.body)
    expect((await json(`/documents/${DOC_SCAN_ID}/reprocess`, { method: 'POST' })).status).toBe(409)
    expect((await settle(DOC_SCAN_ID)).doc).toMatchObject({ status: 'failed', errorCode: 'NO_TEXT_FOUND' })
  })

  it('fails while Ollama is down and recovers on Retry', async () => {
    setMockSettings({ ollamaDown: true })
    const { body } = await upload('a.txt', 'hello')
    expect((await settle(body.id)).doc.errorCode).toBe('EMBEDDING_UNAVAILABLE')
    setMockSettings({ ollamaDown: false })
    await json(`/documents/${body.id}/reprocess`, { method: 'POST' })
    expect((await settle(body.id)).doc.status).toBe('ready')
  })

  it.each([
    ['an empty file', 'a.md', '', 400, 'VALIDATION_FAILED'],
    ['an unsupported type', 'a.docx', 'x', 415, 'UNSUPPORTED_FILE_TYPE'],
    ['text renamed to .pdf', 'a.pdf', 'plain text', 415, 'UNSUPPORTED_FILE_TYPE'],
    ['a file over 25 MB', 'big.txt', new Uint8Array(25 * 1024 * 1024 + 1).fill(97), 413, 'FILE_TOO_LARGE'],
  ])('rejects %s', async (_label, name, content, status, code) => {
    const res = await upload(name, content)
    expect(res.status).toBe(status)
    expect(res.body.code).toBe(code)
    assertSchema('ProblemDetails', res.body)
  })

  it('rejects a duplicate name in the same project only', async () => {
    expect((await upload('same.md', 'a')).status).toBe(201)
    expect((await upload('same.md', 'b')).status).toBe(409)
    expect((await upload('same.md', 'b', null)).status).toBe(201)
  })

  it('deletes a document', async () => {
    expect((await json(`/documents/${DOC_REFERENCE_ID}`, { method: 'DELETE' })).status).toBe(204)
    expect((await json(`/documents/${DOC_REFERENCE_ID}`)).status).toBe(404)
  })
})

describe('passage search', () => {
  type Result = { byMeaning: boolean; items: Array<{ fileName: string; meaningRank: number | null; wordRank: number | null }> }

  it('matches the contract, and finds words only while Ollama is down', async () => {
    const form = new FormData()
    form.append('file', new File(['# Notes'], 'zebra.md'))
    const doc = (await (await fetch(`${API}/documents`, { method: 'POST', body: form })).json()) as { id: string }
    const names = async () => (await json<Result>('/documents/search?q=zebra')).body.items.map((i) => i.fileName)
    expect(await names()).not.toContain('zebra.md')
    setMockSettings({ delayScale: 0 })
    expect((await json<{ status: string }>(`/documents/${doc.id}`)).body.status).toBe('ready')

    const found = await json<Result>('/documents/search?q=zebra')
    assertSchema('DocumentSearchResult', found.body)
    expect(found.body.byMeaning).toBe(true)
    expect(found.body.items[0]).toMatchObject({ fileName: 'zebra.md', meaningRank: 1, wordRank: 1 })

    setMockSettings({ ollamaDown: true })
    const down = await json<Result>('/documents/search?q=something')
    assertSchema('DocumentSearchResult', down.body)
    expect(down.body).toEqual({ byMeaning: false, items: [] })
    expect((await json('/documents/search?q=a')).status).toBe(400)
  })
})

describe('attachments and document scopes (F3)', () => {
  type Doc = { id: string; scope: string; projectId: string | null; conversationId: string | null; status: string }
  type Thread = { messages: Array<{ id: string; role: string; content: Array<{ type: string; documentId?: string; fileName?: string }> }> }

  async function upload(name: string, fields: Record<string, string> = { forChat: 'true' }) {
    const form = new FormData()
    form.set('file', new File(['# Hi'], name))
    for (const [k, v] of Object.entries(fields)) form.set(k, v)
    const res = await fetch(`${API}/documents`, { method: 'POST', body: form })
    return { status: res.status, body: (await res.json()) as Doc }
  }
  async function readyFile(name = 'notes.md') {
    const { body } = await upload(name)
    setMockSettings({ delayScale: 0 })
    await json(`/documents/${body.id}`)
    setMockSettings({ delayScale: 0.05 })
    return body.id
  }
  const sendWith = (conversationId: string, attachmentIds: string[], text = 'Summarise this') =>
    json<{ generationId: string; userMessageId: string; code?: string; detail?: string }>(`/conversations/${conversationId}/messages`, {
      method: 'POST',
      body: JSON.stringify({ clientMessageId: crypto.randomUUID(), text, attachmentIds }),
    })
  const listed = async () => (await json<Doc[]>('/documents')).body.map((d) => d.id)

  it('sends a file with a message, and the answer cites it', async () => {
    const chat = await newConversation()
    const id = await readyFile()
    expect(await listed()).not.toContain(id)
    const { status, body } = await sendWith(chat, [id])
    expect(status).toBe(202)
    const events = await (await openStream(body.generationId)).readToEnd()
    events.forEach((e) => assertSseEvent(e))
    expect(fold(events).content.find((p) => p.type === 'citation')).toMatchObject({ sourceId: id, title: 'notes.md' })

    const thread = await json<Thread>(`/conversations/${chat}/messages`)
    assertSchema('MessageThread', thread.body)
    expect(thread.body.messages[0]!.content[0]).toMatchObject({ type: 'attachment', documentId: id, fileName: 'notes.md' })
    const doc = await json<Doc>(`/documents/${id}`)
    assertSchema('Document', doc.body)
    expect(doc.body).toMatchObject({ scope: 'chat', conversationId: chat })
    expect(await listed()).toContain(id)
  })

  it('an edited message keeps its files', async () => {
    const chat = await newConversation()
    const { body } = await sendWith(chat, [await readyFile()])
    await (await openStream(body.generationId)).readToEnd()
    const edited = await json(`/messages/${body.userMessageId}/edit`, { method: 'POST', body: JSON.stringify({ clientMessageId: crypto.randomUUID(), text: 'Shorter' }) })
    expect(edited.status).toBe(202)
    const thread = await json<Thread>(`/conversations/${chat}/messages`)
    expect(thread.body.messages[0]!.content.map((p) => p.type)).toEqual(['attachment', 'text'])
  })

  it('refuses a file that is not ready, and attaches nothing', async () => {
    setMockSettings({ delayScale: 1 })
    const chat = await newConversation()
    const { body: doc } = await upload('slow.md')
    const res = await sendWith(chat, [doc.id])
    expect(res.status).toBe(409)
    expect(res.body.code).toBe('ATTACHMENT_NOT_READY')
    assertSchema('ProblemDetails', res.body)
    expect((await json<Doc>(`/documents/${doc.id}`)).body.conversationId).toBeNull()
    expect((await json<Thread>(`/conversations/${chat}/messages`)).body.messages).toEqual([])
  })

  it('refuses files that belong somewhere else', async () => {
    const id = await readyFile()
    const first = await newConversation()
    expect((await sendWith(first, [id])).status).toBe(202)
    const other = await newConversation()
    expect((await sendWith(other, [id])).status).toBe(400)
    expect((await sendWith(other, [DOC_REFERENCE_ID])).status).toBe(400)
    expect((await sendWith(other, [crypto.randomUUID()])).status).toBe(400)
  })

  it('sets the scope from the upload', async () => {
    expect((await upload('a.md')).body.scope).toBe('chat')
    expect((await upload('a.md')).status).toBe(201)
    expect((await upload('a.md', {})).body.scope).toBe('library')
    expect((await upload('a.md', { projectId: PROJECT_SPRING_ID })).body).toMatchObject({ scope: 'project', projectId: PROJECT_SPRING_ID })
    expect((await upload('b.md', { projectId: PROJECT_SPRING_ID, forChat: 'true' })).status).toBe(400)
  })

  it('deleting a chat deletes its files; deleting a project moves files to the library', async () => {
    const chat = await newConversation()
    const id = await readyFile()
    await sendWith(chat, [id])
    await json(`/conversations/${chat}`, { method: 'DELETE' })
    expect((await json(`/documents/${id}`)).status).toBe(404)
    await json(`/projects/${PROJECT_SPRING_ID}`, { method: 'DELETE' })
    expect((await json<Doc>(`/documents/${DOC_REFERENCE_ID}`)).body).toMatchObject({ scope: 'library', projectId: null })
  })

  it('keeps temporary chats out of the list, and purges files never sent', async () => {
    const temporary = await json<{ id: string }>('/conversations', { method: 'POST', body: JSON.stringify({ isTemporary: true }) })
    const sent = await readyFile()
    await sendWith(temporary.body.id, [sent])
    expect(await listed()).not.toContain(sent)

    const unsent = await readyFile()
    backend.db.documents.get(unsent)!.createdAt = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString()
    await listed()
    expect(backend.db.documents.has(unsent)).toBe(false)
    expect(backend.db.documents.has(sent)).toBe(true)
  })
})

describe('approving with edited arguments (F3)', () => {
  async function pending() {
    setMockSettings({ scenario: 'approval' })
    const { body } = await send(await newConversation())
    const stream = await openStream(body.generationId)
    const events = await stream.readUntil((e) => e.event === 'tool_approval_required')
    const { executionId } = JSON.parse(events.at(-1)!.data) as { executionId: string }
    const approve = (args: unknown) =>
      json(`/tool-executions/${executionId}/approve`, { method: 'POST', body: JSON.stringify({ arguments: args }) })
    return { stream, approve, generationId: body.generationId }
  }

  it('runs the tool with the edited values', async () => {
    const { stream, approve } = await pending()
    expect((await approve({ title: 'My title', content: 'Mine' })).status).toBe(204)
    await stream.readToEnd()
    assertWellFormedStream(stream.received)
    const answer = fold(stream.received)
    expect(answer.content.find((p) => p.type === 'tool_call')).toMatchObject({ status: 'succeeded', arguments: { title: 'My title', content: 'Mine' } })
    expect(textOf(answer)).toContain('My title')
  })

  it('refuses missing, extra or empty values and stays pending', async () => {
    const { approve, stream } = await pending()
    for (const args of [{ title: 'x' }, { title: 'x', content: 'y', extra: 'z' }, { title: ' ', content: 'y' }]) {
      const res = await approve(args)
      expect(res.status).toBe(400)
      assertSchema('ProblemDetails', res.body)
    }
    expect((await approve({ title: 'x', content: 'y' })).status).toBe(204)
    await stream.readToEnd()
  })
})

describe('context manifest (F3)', () => {
  type Gen = { contextManifest: { estimatedPromptTokens: number; layers: Array<{ kind: string; tokens: number; included?: number }> }; usage: { estimatedPromptTokens: number; promptTokens: number }; truncation: string }

  async function run(scenario: ScenarioId, conversationId?: string) {
    setMockSettings({ scenario })
    const { body } = await send(conversationId ?? (await newConversation()))
    await (await openStream(body.generationId)).readToEnd()
    const generation = await json<Gen>(`/generations/${body.generationId}`)
    assertSchema('Generation', generation.body)
    return generation.body
  }
  const layer = (g: Gen, kind: string) => g.contextManifest.layers.find((l) => l.kind === kind)

  it('layers add up to the estimate the stream reported', async () => {
    const g = await run('documents')
    const sum = g.contextManifest.layers.reduce((n, l) => n + l.tokens, 0)
    expect(sum).toBe(g.contextManifest.estimatedPromptTokens)
    expect(g.usage.estimatedPromptTokens).toBe(sum)
    expect(g.truncation).toBe('none')
    expect(layer(g, 'document_passages')?.included).toBe(4)
  })

  it('counts earlier messages and project instructions', async () => {
    const c = await json<{ id: string }>('/conversations', { method: 'POST', body: JSON.stringify({ projectId: PROJECT_SPRING_ID }) })
    const first = await run('normal', c.body.id)
    expect(layer(first, 'recent_messages')?.included).toBe(0)
    expect(layer(first, 'project_instructions')?.tokens).toBeGreaterThan(0)
    const second = await run('normal', c.body.id)
    expect(layer(second, 'recent_messages')?.included).toBe(2)
  })

  it('flags a prompt that Ollama cut', async () => {
    const g = await run('truncated')
    expect(g.truncation).toBe('suspected')
    expect(g.usage.promptTokens).toBe(8192)
  })
})

describe('personalisation (F4)', () => {
  type Layer = { kind: string; tokens: number; included?: number }
  type Gen = { contextManifest: { layers: Layer[] }; promptVersion: string; assistantId: string | null; modelId: string }
  type Mem = { id: string; content: string; status: string; origin: string; source: { title: string; conversationId: string } | null }
  type Asst = { id: string; name: string; builtIn: boolean }

  const call = <T>(method: string, path: string, body?: unknown) => json<T>(path, { method, ...(body ? { body: JSON.stringify(body) } : {}) })
  const memories = async () => {
    const { body } = await call<Mem[]>('GET', '/memories')
    body.forEach((m) => assertSchema('Memory', m))
    return body
  }
  const assistant = async (name: string) => (await call<Asst[]>('GET', '/assistants')).body.find((a) => a.name === name)!

  async function ask(text: string, conversation: object = {}) {
    const c = await call<{ id: string }>('POST', '/conversations', conversation)
    const { body } = await send(c.body.id, text)
    const events = await (await openStream(body.generationId)).readToEnd()
    assertWellFormedStream(events)
    const g = await json<Gen>(`/generations/${body.generationId}`)
    assertSchema('Generation', g.body)
    return { id: c.body.id, g: g.body, answer: fold(events), layer: (kind: string) => g.body.contextManifest.layers.find((l) => l.kind === kind)! }
  }

  it('settings: reads, changes one field at a time, and rejects bad values', async () => {
    const before = await call<{ customInstructions: string }>('GET', '/settings')
    assertSchema('UserSettings', before.body)
    const after = await call<{ customInstructions: string; memoryEnabled: boolean }>('PATCH', '/settings', { memoryEnabled: false })
    assertSchema('UserSettings', after.body)
    expect(after.body).toMatchObject({ customInstructions: before.body.customInstructions, memoryEnabled: false })

    const tooLong = await call('PATCH', '/settings', { customInstructions: 'x'.repeat(4001) })
    expect(tooLong.status).toBe(400)
    assertSchema('ProblemDetails', tooLong.body)
    expect((await call<{ code: string }>('PATCH', '/settings', { defaultModelId: 'nope' })).body.code).toBe('MODEL_NOT_FOUND')
    const me = await call('PATCH', '/auth/me', { displayName: ' Sam ' })
    assertSchema('User', me.body)
    expect(me.body).toMatchObject({ displayName: 'Sam' })
  })

  it('memories: add, correct, pause, accept and delete', async () => {
    const added = await call<Mem>('POST', '/memories', { content: 'Likes diagrams.' })
    expect(added.status).toBe(201)
    assertSchema('Memory', added.body)
    expect(added.body).toMatchObject({ origin: 'explicit', status: 'active', source: null })
    const duplicate = await call('POST', '/memories', { content: ' likes DIAGRAMS. ' })
    expect(duplicate.status).toBe(409)
    assertSchema('ProblemDetails', duplicate.body)

    const path = `/memories/${added.body.id}`
    expect((await call<Mem>('PATCH', path, { content: 'Likes sequence diagrams.' })).body.content).toBe('Likes sequence diagrams.')
    expect((await call<Mem>('PATCH', path, { status: 'disabled' })).body.status).toBe('disabled')
    expect((await call('PATCH', path, { status: 'candidate' })).status).toBe(400)

    const suggestion = (await memories()).find((m) => m.status === 'candidate')!
    expect(suggestion.source?.title).toBe('LLD: parking lot design')
    expect((await call<Mem>('PATCH', `/memories/${suggestion.id}`, { status: 'active' })).body.status).toBe('active')

    expect((await call('DELETE', path)).status).toBe(204)
    expect((await call('DELETE', path)).status).toBe(404)
    expect((await call('DELETE', '/memories')).status).toBe(204)
    expect(await memories()).toEqual([])
  })

  it('uses relevant memories, and none when the global switch is off', async () => {
    const on = await ask('How should I structure a Spring service?')
    expect(on.layer('memories').included).toBe(1)
    expect(on.layer('memories').tokens).toBeGreaterThan(0)
    expect((await ask('What is a monad?')).layer('memories').included).toBe(0)
    await call('PATCH', '/settings', { memoryEnabled: false })
    expect((await ask('How should I structure a Spring service?')).layer('memories')).toMatchObject({ included: 0, tokens: 0 })
  })

  it('"remember that..." saves at once, but not when memory is off or the chat is temporary', async () => {
    const saved = await ask('Remember that I deploy on Fridays')
    expect(saved.answer.content[0]).toMatchObject({ type: 'tool_call', name: 'save_memory', status: 'succeeded' })
    expect(textOf(saved.answer)).toBe(MEMORY_SAVED_ANSWER)
    expect((await memories())[0]).toMatchObject({ content: 'I deploy on Fridays.', origin: 'explicit', status: 'active', source: { conversationId: saved.id } })

    const count = (await memories()).length
    expect(textOf((await ask('Remember that I like tea', { isTemporary: true })).answer)).toBe(MEMORY_TEMPORARY_ANSWER)
    expect(textOf((await ask('Remember that my password is hunter2')).answer)).toBe(MEMORY_SECRET_ANSWER)
    await call('PATCH', '/settings', { memoryEnabled: false })
    expect(textOf((await ask('Remember that I like tea')).answer)).toBe(MEMORY_OFF_ANSWER)
    expect(await memories()).toHaveLength(count)
  })

  it('suggests a memory after a chat, under the same rules', async () => {
    const text = 'I prefer constructor injection. Show me an example.'
    const suggested = async () => (await memories()).filter((m) => m.content === 'Prefers constructor injection.')
    await ask(text, { isTemporary: true })
    expect(await suggested()).toEqual([])
    await call('PATCH', '/settings', { memoryEnabled: false })
    await ask(text)
    expect(await suggested()).toEqual([])
    await call('PATCH', '/settings', { memoryEnabled: true })
    await ask(text)
    await ask(text)
    expect(await suggested()).toMatchObject([{ status: 'candidate', origin: 'extracted' }])
  })

  it('keeps a memory when its chat is deleted, without the source', async () => {
    const { id } = await ask('Remember that I deploy on Fridays')
    await call('DELETE', `/conversations/${id}`)
    expect((await memories())[0]).toMatchObject({ content: 'I deploy on Fridays.', source: null })
  })

  it('assistants: built-in ones are read-only, own ones can be changed', async () => {
    const list = await call<Asst[]>('GET', '/assistants')
    list.body.forEach((a) => assertSchema('Assistant', a))
    expect(list.body.map((a) => a.builtIn)).toEqual([true, true, false])
    const tutor = await assistant('Tutor')
    for (const method of ['PATCH', 'DELETE']) {
      const refused = await call(method, `/assistants/${tutor.id}`, method === 'PATCH' ? { name: 'X' } : undefined)
      expect(refused.status).toBe(403)
      assertSchema('ProblemDetails', refused.body)
    }
    const created = await call<Asst>('POST', '/assistants', { name: ' SQL helper ', instructions: 'Explain plans.', allowedTools: ['web_search'] })
    expect(created.status).toBe(201)
    assertSchema('Assistant', created.body)
    expect(created.body).toMatchObject({ name: 'SQL helper', builtIn: false, defaultModelId: null })
    expect((await call('POST', '/assistants', { name: 'No instructions' })).status).toBe(400)
    expect((await call('PATCH', `/assistants/${created.body.id}`, { name: ' ' })).status).toBe(400)
    expect((await call<Asst>('PATCH', `/assistants/${created.body.id}`, { name: 'Query helper' })).body.name).toBe('Query helper')
  })

  it('an assistant shapes the answer, the prompt, the model and the tools', async () => {
    const tutor = await assistant('Tutor')
    const taught = await ask('Explain static membership', { assistantId: tutor.id })
    expect(textOf(taught.answer)).toBe(TUTOR_ANSWER)
    expect(taught.g).toMatchObject({ assistantId: tutor.id, promptVersion: 'system/tutor@v1' })
    expect(taught.layer('custom_instructions').included).toBe(2)

    const reviewer = await ask('Review this', { assistantId: (await assistant('Java reviewer')).id })
    expect(reviewer.g.modelId).toBe('deepseek-r1')

    // Not in the Tutor's tool policy, so the search scenario can't call it.
    setMockSettings({ scenario: 'tools' })
    const blocked = await ask('Search the web', { assistantId: tutor.id })
    expect(blocked.answer.content.some((p) => p.type === 'tool_call')).toBe(false)
    expect((await call('POST', '/conversations', { assistantId: crypto.randomUUID() })).status).toBe(400)
  })

  it('deleting an assistant moves its chats to the general one', async () => {
    const own = await assistant('Java reviewer')
    const c = await call<{ id: string; assistantId: string }>('POST', '/conversations', { assistantId: own.id })
    assertSchema('Conversation', c.body)
    expect(c.body.assistantId).toBe(own.id)
    expect((await call('DELETE', `/assistants/${own.id}`)).status).toBe(204)
    expect((await call<{ assistantId: null }>('GET', `/conversations/${c.body.id}`)).body.assistantId).toBeNull()
  })

  it('the default model in settings applies to new chats', async () => {
    await call('PATCH', '/settings', { defaultModelId: 'deepseek-r1' })
    expect((await call<{ defaultModelId: string }>('POST', '/conversations', {})).body.defaultModelId).toBe('deepseek-r1')
  })

  it('usage, export and account deletion', async () => {
    await ask('Hello there')
    const usage = await call<{ models: Array<{ answers: number }> }>('GET', '/usage?days=30')
    assertSchema('UsageSummary', usage.body)
    expect(usage.body.models[0]!.answers).toBeGreaterThan(0)

    const res = await fetch(`${API}/account/export`)
    expect(res.headers.get('content-disposition')).toMatch(/codefarm-ai-export-.*\.json/)
    assertSchema('AccountExport', await res.json())

    expect((await call('DELETE', '/account', { password: 'wrong' })).status).toBe(403)
    expect((await call('GET', '/auth/me')).status).toBe(200)
    expect((await call('DELETE', '/account', { password: 'a long password' })).status).toBe(204)
    expect((await call('GET', '/auth/me')).status).toBe(401)
  })

  it('settings, memories and assistants survive a reload', async () => {
    await call('PATCH', '/settings', { memoryEnabled: false })
    await call('POST', '/memories', { content: 'Likes diagrams.' })
    const saved = JSON.parse(JSON.stringify(snapshot(backend.db, backend.engine)))
    backend = createMockBackend({ restore: saved })
    server.resetHandlers(...backend.handlers)
    expect((await call<{ memoryEnabled: boolean }>('GET', '/settings')).body.memoryEnabled).toBe(false)
    expect((await memories())[0]!.content).toBe('Likes diagrams.')
    expect(await assistant('Java reviewer')).toBeDefined()
  })
})
