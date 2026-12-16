import { describe, expect, it } from 'vitest'
import type { Conversation, Message } from '@/api/types'
import { createDb, createConversation, purgeExpiredTemporary, TEMPORARY_TTL_MS } from './db'
import { exportFileName, exportMarkdown } from './export'

describe('export', () => {
  it('makes safe file names', () => {
    expect(exportFileName('pgvector: HNSW vs IVFFlat', 'markdown')).toBe('pgvector-hnsw-vs-ivfflat.md')
    expect(exportFileName('Résumé ☕ notes', 'json')).toBe('resume-notes.json')
    expect(exportFileName('???', 'markdown')).toBe('conversation.md')
  })

  it('writes Markdown with roles, models and sources, without reasoning', () => {
    const conversation = { title: 'Kafka' } as Conversation
    const messages = [
      { role: 'user', content: [{ type: 'text', text: 'Q?' }], status: 'complete' },
      {
        role: 'assistant',
        modelId: 'llama3.1-8b',
        status: 'complete',
        content: [
          { type: 'reasoning', text: 'secret thoughts' },
          { type: 'text', text: 'A [1].' },
          { type: 'citation', marker: 1, sourceType: 'web', sourceId: 's', title: 'Docs', url: 'https://kafka.apache.org' },
        ],
      },
      { role: 'assistant', content: [], status: 'cancelled' },
    ] as unknown as Message[]
    const md = exportMarkdown(conversation, messages, new Date('2026-12-13T10:00:00Z'))
    expect(md).toContain('# Kafka\n\n_Exported from Codefarm AI on 2026-12-13._')
    expect(md).toContain('## You\n\nQ?')
    expect(md).toContain('## Codefarm AI (llama3.1-8b)\n\nA [1].\n\nSources:\n\n1. [Docs](https://kafka.apache.org)')
    expect(md).toContain('_No answer (cancelled)._')
    expect(md).not.toContain('secret thoughts')
  })
})

describe('temporary chats', () => {
  it('are deleted 24 hours after their last activity, and normal chats never are', () => {
    const db = createDb()
    const old = new Date(Date.now() - TEMPORARY_TTL_MS - 1000).toISOString()
    const expired = createConversation(db, { isTemporary: true, updatedAt: old })
    const fresh = createConversation(db, { isTemporary: true })
    const kept = createConversation(db, { updatedAt: old })

    expect(purgeExpiredTemporary(db)).toEqual([expired.id])
    expect(db.conversations.has(fresh.id)).toBe(true)
    expect(db.conversations.has(kept.id)).toBe(true)
  })
})
