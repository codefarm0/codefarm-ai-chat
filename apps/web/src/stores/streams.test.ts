import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { GenerationEvent } from '@/api/types'

type Handlers = { onEvent: (ev: GenerationEvent) => void; onConnectionChange?: (s: string) => void }
const calls: Array<{ id: string; handlers: Handlers; options: { lastEventId?: number } }> = []

vi.mock('@/api/events', () => ({
  subscribeToGeneration: (id: string, handlers: Handlers, options: { lastEventId?: number } = {}) => {
    calls.push({ id, handlers, options })
    return { close: vi.fn() }
  },
}))

const { resetStreams, startStream, useStreamStore, isStreaming } = await import('./streams')

const GEN = '11111111-1111-4111-8111-111111111111'
const delta = (id: number, text: string): GenerationEvent => ({ id, event: 'content_delta', data: { v: 1, text } })
const done = (id: number): GenerationEvent => ({
  id,
  event: 'generation_completed',
  data: { v: 1, generationId: GEN, finishReason: 'stop' },
})

let frames: Array<() => void> = []

beforeEach(() => {
  calls.length = 0
  frames = []
  vi.stubGlobal('requestAnimationFrame', (cb: () => void) => frames.push(cb))
  sessionStorage.clear()
  resetStreams()
})
afterEach(() => vi.unstubAllGlobals())

const runFrame = () => {
  const pending = frames
  frames = []
  pending.forEach((f) => f())
}

describe('stream store', () => {
  it('applies a burst of events in one store update per frame', () => {
    startStream(GEN)
    const updates = vi.fn()
    const unsubscribe = useStreamStore.subscribe(updates)
    for (let i = 1; i <= 50; i++) calls[0]!.handlers.onEvent(delta(i, 'x'))
    expect(updates).not.toHaveBeenCalled()
    expect(frames).toHaveLength(1)

    runFrame()
    expect(updates).toHaveBeenCalledTimes(1)
    const answer = useStreamStore.getState().streams[GEN]!.answer
    expect(answer.content).toEqual([{ type: 'text', text: 'x'.repeat(50) }])
    expect(answer.lastEventId).toBe(50)
    unsubscribe()
  })

  it('saves a snapshot per frame and resumes from it with lastEventId', () => {
    startStream(GEN)
    calls[0]!.handlers.onEvent(delta(1, 'Hello '))
    calls[0]!.handlers.onEvent(delta(2, 'world'))
    runFrame()
    expect(JSON.parse(sessionStorage.getItem(`codefarm.stream.${GEN}`)!).lastEventId).toBe(2)

    // A page refresh: memory is gone, sessionStorage is not.
    resetStreams()
    startStream(GEN)
    expect(calls[1]!.options.lastEventId).toBe(2)
    expect(useStreamStore.getState().streams[GEN]!.answer.content).toEqual([{ type: 'text', text: 'Hello world' }])

    // A replayed event is ignored; only new text is added.
    calls[1]!.handlers.onEvent(delta(2, 'world'))
    calls[1]!.handlers.onEvent(delta(3, '!'))
    runFrame()
    expect(useStreamStore.getState().streams[GEN]!.answer.content).toEqual([{ type: 'text', text: 'Hello world!' }])
  })

  it('calls onEnd once at the terminal event and clears the snapshot', () => {
    const onEnd = vi.fn()
    startStream(GEN, { onEnd })
    calls[0]!.handlers.onEvent(delta(1, 'Hi'))
    calls[0]!.handlers.onEvent(done(2))
    runFrame()
    expect(onEnd).toHaveBeenCalledTimes(1)
    expect(onEnd.mock.calls[0]![0].status).toBe('completed')
    expect(isStreaming(GEN)).toBe(false)
    expect(sessionStorage.getItem(`codefarm.stream.${GEN}`)).toBeNull()

    // Starting again for a finished generation does nothing.
    startStream(GEN)
    expect(calls).toHaveLength(1)
  })

  it('drops the live copy when only a stand-in terminal event arrives', () => {
    sessionStorage.setItem(
      `codefarm.stream.${GEN}`,
      JSON.stringify({ status: 'running', content: [{ type: 'text', text: 'partial' }], lastEventId: 9 }),
    )
    startStream(GEN)
    calls[0]!.handlers.onEvent(done(1))
    runFrame()
    expect(useStreamStore.getState().streams[GEN]).toBeUndefined()
  })

  it('tracks the connection state', () => {
    startStream(GEN)
    calls[0]!.handlers.onConnectionChange?.('reconnecting')
    expect(useStreamStore.getState().streams[GEN]!.connection).toBe('reconnecting')
  })
})
