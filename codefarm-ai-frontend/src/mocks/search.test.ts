import { describe, expect, it } from 'vitest'
import type { Conversation } from '@/api/types'
import { matchConversation, plainText, snippetAround } from './search'

const conversation = { id: 'c1', title: 'Kafka consumer rebalancing' } as Conversation
const message = (id: string, text: string, createdAt = '2026-12-01T00:00:00Z') => ({
  id,
  createdAt,
  content: [{ type: 'text' as const, text }],
})

describe('mock search', () => {
  it('strips Markdown so snippets read as plain text', () => {
    expect(plainText([{ type: 'text', text: 'Use **static** `group.instance.id`\n\n```java\nx()\n```' }])).toBe(
      'Use static group.instance.id x()',
    )
  })

  it('cuts a snippet around the match on word boundaries', () => {
    const text = `${'lorem '.repeat(40)}needle ${'ipsum '.repeat(40)}`.trim()
    const snippet = snippetAround(text, text.indexOf('needle'))
    expect(snippet.startsWith('…')).toBe(true)
    expect(snippet.endsWith('…')).toBe(true)
    expect(snippet).toContain('needle')
    expect(snippet.length).toBeLessThanOrEqual(162)
    expect(snippet).not.toMatch(/…\S*m\b ?$/) // no half words at the start
  })

  it('prefers the whole phrase, then single words, then the title', () => {
    const messages = [message('m1', 'Only the word static here.'), message('m2', 'Static membership keeps ids.', '2026-12-02T00:00:00Z')]
    expect(matchConversation(conversation, messages, 'static membership')?.messageId).toBe('m2')
    expect(matchConversation(conversation, messages, 'static')?.messageId).toBe('m1')
    expect(matchConversation(conversation, messages, 'rebalancing')).toEqual({ conversation, snippet: conversation.title, messageId: null })
  })

  it('needs every word, ignoring case', () => {
    const messages = [message('m1', 'Cooperative sticky assignor')]
    expect(matchConversation(conversation, messages, 'COOPERATIVE kafka')).not.toBeNull()
    expect(matchConversation(conversation, messages, 'cooperative zookeeper')).toBeNull()
    expect(matchConversation(conversation, messages, '   ')).toBeNull()
    expect(matchConversation(conversation, messages, 'coop stick')).not.toBeNull()
    expect(matchConversation(conversation, messages, 'operative')).toBeNull()
  })
})
