import type { Conversation } from '@/api/types'

export interface ConversationGroup {
  label: string
  items: Conversation[]
}

const DAY = 86_400_000

/** Groups conversations (already newest first) by how recently they changed, in local time. */
export function groupConversations(items: Conversation[], now = new Date()): ConversationGroup[] {
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const groups: ConversationGroup[] = [
    { label: 'Today', items: [] },
    { label: 'Yesterday', items: [] },
    { label: 'Previous 7 days', items: [] },
    { label: 'Older', items: [] },
  ]
  for (const c of items) {
    const t = Date.parse(c.updatedAt)
    const index = t >= startOfToday ? 0 : t >= startOfToday - DAY ? 1 : t >= startOfToday - 7 * DAY ? 2 : 3
    groups[index]!.items.push(c)
  }
  return groups.filter((g) => g.items.length > 0)
}
