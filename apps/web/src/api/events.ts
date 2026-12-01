/**
 * Subscribes to a generation's event stream.
 *
 * We manage reconnection ourselves instead of relying on EventSource's built-in retry:
 * on any error we close the source and reopen it with `?lastEventId=<last id seen>`.
 * Reasons (see docs/api/openapi.yaml):
 * - Chromium does not pass the Last-Event-ID header to service workers on a native
 *   reconnect, so resume silently restarts from event 1 behind a worker (verified 2026-11-11).
 * - A new EventSource can't set headers, so resuming after a page refresh needs the query.
 * The server replays only events after that id; the reducer also drops any id it has seen.
 */
import { API_BASE } from './client'
import { isTerminalEvent, type GenerationEvent, type SseEventName } from './types'

const EVENT_NAMES: SseEventName[] = [
  'generation_queued',
  'generation_started',
  'thinking_delta',
  'content_delta',
  'tool_call_requested',
  'tool_approval_required',
  'tool_call_started',
  'tool_call_completed',
  'citation',
  'usage',
  'generation_completed',
  'generation_failed',
  'generation_cancelled',
]

export type ConnectionState = 'connecting' | 'open' | 'reconnecting' | 'closed'

export interface GenerationSubscription {
  close(): void
}

const BACKOFF_MS = [250, 1000, 2000, 5000, 10_000]

export function subscribeToGeneration(
  generationId: string,
  handlers: {
    onEvent: (ev: GenerationEvent) => void
    onConnectionChange?: (state: ConnectionState) => void
  },
  options: { lastEventId?: number } = {},
): GenerationSubscription {
  let lastEventId = options.lastEventId ?? 0
  let source: EventSource | null = null
  let retryTimer: ReturnType<typeof setTimeout> | undefined
  let attempt = 0
  let finished = false

  const setState = (s: ConnectionState) => handlers.onConnectionChange?.(s)

  function finish() {
    finished = true
    clearTimeout(retryTimer)
    source?.close()
    source = null
    setState('closed')
  }

  function connect() {
    const query = lastEventId > 0 ? `?lastEventId=${lastEventId}` : ''
    const es = new EventSource(`${API_BASE}/generations/${generationId}/events${query}`, { withCredentials: true })
    source = es

    es.onopen = () => {
      attempt = 0
      setState('open')
    }
    es.onerror = () => {
      if (finished) return
      es.close()
      source = null
      setState('reconnecting')
      const delay = BACKOFF_MS[Math.min(attempt++, BACKOFF_MS.length - 1)]
      retryTimer = setTimeout(connect, delay)
    }

    for (const name of EVENT_NAMES) {
      es.addEventListener(name, (e) => {
        const message = e as MessageEvent<string>
        const id = Number(message.lastEventId)
        if (id > lastEventId) lastEventId = id
        handlers.onEvent({ id, event: name, data: JSON.parse(message.data) } as GenerationEvent)
        if (isTerminalEvent(name)) finish()
      })
    }
  }

  setState('connecting')
  connect()

  return { close: finish }
}
