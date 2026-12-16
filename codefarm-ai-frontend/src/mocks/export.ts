/**
 * Conversation export, as the server will produce it (Milestone 3). Markdown is for reading,
 * JSON for keeping: it holds the full message objects of the active thread.
 */
import type { AttachmentPart, CitationPart, Conversation, ConversationExport, Message } from '@/api/types'

export function exportJson(conversation: Conversation, messages: Message[], now = new Date()): ConversationExport {
  return { version: 1, exportedAt: now.toISOString(), conversation, messages }
}

export function exportMarkdown(conversation: Conversation, messages: Message[], now = new Date()): string {
  const lines = [`# ${conversation.title}`, '', `_Exported from Codefarm AI on ${now.toISOString().slice(0, 10)}._`]
  for (const m of messages) {
    const text = m.content.map((p) => (p.type === 'text' ? p.text : '')).join('').trim()
    lines.push('', m.role === 'user' ? '## You' : `## Codefarm AI${m.modelId ? ` (${m.modelId})` : ''}`, '')
    lines.push(text || (m.role === 'assistant' ? `_No answer (${m.status})._` : ''))
    const files = m.content.filter((p): p is AttachmentPart => p.type === 'attachment')
    if (files.length > 0) lines.push('', `Attached: ${files.map((f) => f.fileName).join(', ')}`)
    const citations = m.content.filter((p): p is CitationPart => p.type === 'citation')
    if (citations.length > 0) {
      lines.push('', 'Sources:', '')
      for (const c of citations) lines.push(`${c.marker}. ${c.url ? `[${c.title}](${c.url})` : c.title}${c.locator ? `, ${c.locator}` : ''}`)
    }
  }
  return `${lines.join('\n')}\n`
}

/** A safe file name from a title: `kafka-consumer-rebalancing.md`. */
export function exportFileName(title: string, format: 'markdown' | 'json'): string {
  const base =
    title
      .toLowerCase()
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60)
      .replace(/-+$/, '') || 'conversation'
  return `${base}.${format === 'json' ? 'json' : 'md'}`
}
