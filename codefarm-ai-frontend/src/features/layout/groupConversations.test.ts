import { describe, expect, it } from 'vitest'
import type { Conversation } from '@/api/types'
import { groupConversations } from './groupConversations'

const at = (iso: string, title: string) => ({ id: title, title, updatedAt: iso }) as Conversation

describe('groupConversations', () => {
  it('buckets by local day and drops empty groups', () => {
    const now = new Date(2026, 10, 30, 15, 0)
    const items = [
      at(new Date(2026, 10, 30, 9, 0).toISOString(), 'this morning'),
      at(new Date(2026, 10, 29, 23, 0).toISOString(), 'last night'),
      at(new Date(2026, 10, 25, 12, 0).toISOString(), 'last week'),
      at(new Date(2026, 9, 1).toISOString(), 'october'),
    ]
    expect(groupConversations(items, now).map((g) => [g.label, g.items.map((c) => c.title)])).toEqual([
      ['Today', ['this morning']],
      ['Yesterday', ['last night']],
      ['Previous 7 days', ['last week']],
      ['Older', ['october']],
    ])
    expect(groupConversations([items[0]!], now).map((g) => g.label)).toEqual(['Today'])
  })
})
