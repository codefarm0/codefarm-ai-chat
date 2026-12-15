/**
 * Server-Sent Events wire format: encoding (used by the mock) and parsing (used by tests).
 * The browser uses native EventSource; this parser exists so tests can read raw streams.
 * Spec: https://html.spec.whatwg.org/multipage/server-sent-events.html
 */

export type RawSseEvent = { id?: string; event: string; data: string }

export function encodeEvent(id: number, event: string, data: unknown): string {
  const json = JSON.stringify(data)
  return `id: ${id}\nevent: ${event}\ndata: ${json}\n\n`
}

export const encodeComment = (text: string) => `: ${text}\n\n`
export const encodeRetry = (ms: number) => `retry: ${ms}\n\n`

/** Incremental parser: feed text chunks, get complete events back. */
export class SseParser {
  #buffer = ''

  push(chunk: string): RawSseEvent[] {
    this.#buffer += chunk.replace(/\r\n?/g, '\n')
    const events: RawSseEvent[] = []
    let boundary: number
    while ((boundary = this.#buffer.indexOf('\n\n')) !== -1) {
      const block = this.#buffer.slice(0, boundary)
      this.#buffer = this.#buffer.slice(boundary + 2)
      const parsed = parseBlock(block)
      if (parsed) events.push(parsed)
    }
    return events
  }
}

function parseBlock(block: string): RawSseEvent | null {
  let id: string | undefined
  let event = 'message'
  const data: string[] = []
  for (const line of block.split('\n')) {
    if (line === '' || line.startsWith(':')) continue
    const colon = line.indexOf(':')
    const field = colon === -1 ? line : line.slice(0, colon)
    let value = colon === -1 ? '' : line.slice(colon + 1)
    if (value.startsWith(' ')) value = value.slice(1)
    if (field === 'id') id = value
    else if (field === 'event') event = value
    else if (field === 'data') data.push(value)
  }
  // A block with no data (comments, retry) dispatches nothing.
  if (data.length === 0) return null
  return { id, event, data: data.join('\n') }
}

/** Reads a whole Response body as SSE events. Test helper. */
export async function readSseStream(
  response: Response,
  opts: { limit?: number } = {},
): Promise<RawSseEvent[]> {
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader()
  const parser = new SseParser()
  const events: RawSseEvent[] = []
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      events.push(...parser.push(value))
      if (opts.limit !== undefined && events.length >= opts.limit) {
        return events.slice(0, opts.limit)
      }
    }
  } finally {
    await reader.cancel().catch(() => {})
  }
  return events
}
