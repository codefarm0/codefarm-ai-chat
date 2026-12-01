/**
 * Live answers, one entry per generation.
 *
 * - Events come from `subscribeToGeneration` and are folded by the shared `applyEvent` reducer.
 * - Events are queued and applied once per animation frame, so a fast stream causes at most
 *   one store update (and one render) per frame instead of one per token.
 * - Streams belong to the app, not to a component: switching conversation doesn't stop one.
 * - Each frame's answer is saved to sessionStorage. After a page refresh the stream resumes
 *   from that snapshot with `?lastEventId=`, so the server sends only what was missed.
 *   With no snapshot, the server replays from event 1. Either way nothing is lost or repeated.
 */
import { create } from 'zustand'
import { applyEvent, initialAnswer, type AnswerState } from '@/api/accumulate'
import { subscribeToGeneration, type ConnectionState, type GenerationSubscription } from '@/api/events'
import { isTerminalEvent, type GenerationEvent } from '@/api/types'

export interface StreamEntry {
  answer: AnswerState
  connection: ConnectionState
}

interface StreamsState {
  streams: Record<string, StreamEntry>
}

export const useStreamStore = create<StreamsState>(() => ({ streams: {} }))

export const useStream = (generationId: string | null | undefined) =>
  useStreamStore((s) => (generationId ? s.streams[generationId] : undefined))

interface Active {
  subscription: GenerationSubscription
  queue: GenerationEvent[]
  scheduled: boolean
  onEnd?: (answer: AnswerState) => void
}

const active = new Map<string, Active>()

const ENDED = new Set(['completed', 'failed', 'cancelled', 'interrupted'])

const SNAPSHOT_PREFIX = 'codefarm.stream.'

const nextFrame: (cb: () => void) => void =
  typeof requestAnimationFrame === 'function' ? (cb) => requestAnimationFrame(cb) : (cb) => setTimeout(cb, 16)

function readSnapshot(generationId: string): AnswerState | undefined {
  try {
    const raw = sessionStorage.getItem(SNAPSHOT_PREFIX + generationId)
    return raw ? (JSON.parse(raw) as AnswerState) : undefined
  } catch {
    return undefined
  }
}

function writeSnapshot(generationId: string, answer: AnswerState | null) {
  try {
    if (answer) sessionStorage.setItem(SNAPSHOT_PREFIX + generationId, JSON.stringify(answer))
    else sessionStorage.removeItem(SNAPSHOT_PREFIX + generationId)
  } catch {
    // Storage unavailable: a refresh then replays from event 1, which is still correct.
  }
}

function patch(generationId: string, update: (entry: StreamEntry) => StreamEntry) {
  useStreamStore.setState((s) => {
    const entry = s.streams[generationId]
    return entry ? { streams: { ...s.streams, [generationId]: update(entry) } } : s
  })
}

function flush(generationId: string) {
  const a = active.get(generationId)
  if (!a) return
  a.scheduled = false
  const events = a.queue.splice(0)
  if (events.length === 0) return

  let answer = useStreamStore.getState().streams[generationId]?.answer ?? initialAnswer()
  for (const ev of events) answer = applyEvent(answer, ev)
  const ended = events.some((ev) => isTerminalEvent(ev.event))

  if (ended && !ENDED.has(answer.status)) {
    // The server's buffer was gone and it sent only a stand-in terminal event, which the
    // reducer ignored as already seen. Drop the live copy so the UI reads the message over REST.
    useStreamStore.setState((s) => {
      const { [generationId]: _gone, ...rest } = s.streams
      return { streams: rest }
    })
  } else {
    patch(generationId, (entry) => ({ ...entry, answer }))
  }

  writeSnapshot(generationId, ended ? null : answer)
  if (ended) {
    active.delete(generationId)
    a.onEnd?.(answer)
  }
}

/** True while this tab is subscribed to the generation. */
export const isStreaming = (generationId: string) => active.has(generationId)

/**
 * Subscribes to a generation's events. Safe to call repeatedly: an existing subscription is
 * kept. `onEnd` runs once, after the terminal event has been applied.
 */
export function startStream(generationId: string, opts: { onEnd?: (answer: AnswerState) => void } = {}) {
  if (active.has(generationId)) return
  // Already finished in this tab: the REST copy is now the source of truth.
  const existing = useStreamStore.getState().streams[generationId]
  if (existing && ENDED.has(existing.answer.status)) return
  const initial = readSnapshot(generationId) ?? initialAnswer()
  useStreamStore.setState((s) => ({
    streams: { ...s.streams, [generationId]: { answer: initial, connection: 'connecting' } },
  }))

  const entry: Active = {
    queue: [],
    scheduled: false,
    onEnd: opts.onEnd,
    subscription: { close() {} },
  }
  active.set(generationId, entry)
  entry.subscription = subscribeToGeneration(
    generationId,
    {
      onEvent(ev) {
        entry.queue.push(ev)
        if (!entry.scheduled) {
          entry.scheduled = true
          nextFrame(() => flush(generationId))
        }
      },
      onConnectionChange(connection) {
        patch(generationId, (e) => ({ ...e, connection }))
      },
    },
    { lastEventId: initial.lastEventId },
  )
}

/** Closes every subscription and forgets all live answers. For tests. */
export function resetStreams() {
  for (const a of active.values()) a.subscription.close()
  active.clear()
  useStreamStore.setState({ streams: {} })
}
