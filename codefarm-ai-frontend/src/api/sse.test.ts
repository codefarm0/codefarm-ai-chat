import { describe, expect, it } from 'vitest'
import { encodeComment, encodeEvent, encodeRetry, SseParser } from './sse'

describe('SseParser', () => {
  it('parses events split across arbitrary chunks', () => {
    const wire = encodeRetry(1000) + encodeEvent(1, 'content_delta', { v: 1, text: 'Kafka ' }) + encodeComment('ping') + encodeEvent(2, 'content_delta', { v: 1, text: 'rebalancing' })
    const parser = new SseParser()
    const events = []
    for (let i = 0; i < wire.length; i += 7) events.push(...parser.push(wire.slice(i, i + 7)))
    expect(events).toEqual([
      { id: '1', event: 'content_delta', data: '{"v":1,"text":"Kafka "}' },
      { id: '2', event: 'content_delta', data: '{"v":1,"text":"rebalancing"}' },
    ])
  })

  it('joins multi-line data and handles CRLF', () => {
    const parser = new SseParser()
    expect(parser.push('id: 3\r\nevent: x\r\ndata: a\r\ndata: b\r\n\r\n')).toEqual([{ id: '3', event: 'x', data: 'a\nb' }])
  })

  it('keeps newlines inside JSON payloads intact', () => {
    const parser = new SseParser()
    const [ev] = parser.push(encodeEvent(1, 'content_delta', { v: 1, text: 'line 1\nline 2' }))
    expect(JSON.parse(ev!.data).text).toBe('line 1\nline 2')
  })
})
