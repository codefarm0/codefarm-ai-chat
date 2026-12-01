import { describe, expect, it } from 'vitest'
import { applyEvent, initialAnswer } from './accumulate'
import type { GenerationEvent } from './types'

const G = '00000000-0000-4000-8000-0000000000aa'
const X = '00000000-0000-4000-8000-0000000000bb'

const events: GenerationEvent[] = [
  { id: 1, event: 'generation_queued', data: { v: 1, generationId: G, position: 1 } },
  { id: 2, event: 'generation_started', data: { v: 1, generationId: G, modelId: 'deepseek-r1', contextWindow: 16384 } },
  { id: 3, event: 'thinking_delta', data: { v: 1, text: 'Think ' } },
  { id: 4, event: 'thinking_delta', data: { v: 1, text: 'first.' } },
  { id: 5, event: 'content_delta', data: { v: 1, text: 'Hello ' } },
  { id: 6, event: 'content_delta', data: { v: 1, text: 'world' } },
]

const fold = (list: GenerationEvent[]) => list.reduce(applyEvent, initialAnswer())

describe('applyEvent', () => {
  it('merges consecutive deltas into one part per kind', () => {
    const s = fold(events)
    expect(s.status).toBe('running')
    expect(s.content).toEqual([
      { type: 'reasoning', text: 'Think first.' },
      { type: 'text', text: 'Hello world' },
    ])
  })

  it('ignores replayed events, so resume never repeats text', () => {
    const once = fold(events)
    const replayed = fold([...events, ...events.slice(3)])
    expect(replayed).toEqual(once)
  })

  it('tracks a tool through approval to completion', () => {
    let s = fold(events.slice(0, 2))
    s = applyEvent(s, { id: 3, event: 'tool_call_requested', data: { v: 1, executionId: X, name: 'save_note', arguments: {} } })
    s = applyEvent(s, {
      id: 4,
      event: 'tool_approval_required',
      data: { v: 1, executionId: X, name: 'save_note', arguments: {}, expiresAt: '2026-11-11T10:00:00Z' },
    })
    expect(s.status).toBe('awaiting_approval')
    expect(s.pendingApproval?.executionId).toBe(X)
    expect(s.content).toHaveLength(1)

    s = applyEvent(s, { id: 5, event: 'tool_call_started', data: { v: 1, executionId: X, name: 'save_note' } })
    s = applyEvent(s, { id: 6, event: 'tool_call_completed', data: { v: 1, executionId: X, name: 'save_note', status: 'succeeded', durationMs: 12 } })
    expect(s.status).toBe('running')
    expect(s.pendingApproval).toBeUndefined()
    expect(s.content[0]).toMatchObject({ type: 'tool_call', status: 'succeeded', durationMs: 12 })
  })

  it('maps INTERRUPTED failures to the interrupted status', () => {
    const s = applyEvent(fold(events), {
      id: 7,
      event: 'generation_failed',
      data: { v: 1, generationId: G, code: 'INTERRUPTED', message: 'Server restarted', retryable: true },
    })
    expect(s.status).toBe('interrupted')
    expect(s.error?.retryable).toBe(true)
  })
})
