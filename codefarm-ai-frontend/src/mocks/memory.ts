/**
 * Memory rules the server will implement in Milestone 10 (plan section 14), in simple form:
 * which memories fit a request, what "remember that..." saves, and what to suggest.
 */
import type { Memory } from '@/api/types'
import type { Db } from './db'

/** Stored without the title, which is looked up on read so a rename shows. */
export type StoredMemory = Omit<Memory, 'source'> & { sourceConversationId: string | null }

const words = (text: string) => new Set(text.toLowerCase().match(/[a-z0-9.+-]{4,}/g) ?? [])

/** Active memories that share a word with the request. Stands in for embedding similarity. */
export function relevantMemories(db: Db, request: string): StoredMemory[] {
  if (!db.settings.memoryEnabled) return []
  const wanted = words(request)
  return [...db.memories.values()].filter((m) => m.status === 'active' && [...words(m.content)].some((w) => wanted.has(w)))
}

const sentence = (text: string) => {
  const t = text.trim().replace(/[.!]*$/, '')
  return t ? `${t[0]!.toUpperCase()}${t.slice(1)}.` : ''
}

/** The text to save from "remember that I deploy on Fridays", or null. A question about the past isn't one. */
export function rememberRequest(text: string): string | null {
  const match = /^\s*(?:please\s+)?remember(?:\s+that)?[\s:,]+([\s\S]+)$/i.exec(text)
  if (!match || text.trim().endsWith('?')) return null
  return sentence(match[1]!).slice(0, 500) || null
}

/** Looks like a password, key or card number, which memories never keep. Simpler than the server's rule. */
export const looksSecret = (text: string) =>
  /\b(passwords?|passwd|passphrase|passcode|api[ _-]?keys?|secret[ _-]?keys?|private[ _-]?keys?)\b|\b(?:\d[ -]?){13,19}\b/i.test(text)

const VERBS: Array<[RegExp, string]> = [
  [/^i prefer /i, 'Prefers '],
  [/^i use /i, 'Uses '],
  [/^i work /i, 'Works '],
  [/^i(?:['’]m| am) learning /i, 'Is learning '],
]

/** A memory to suggest from something the user said about themselves, or null. */
export function suggestionFrom(text: string): string | null {
  for (const part of text.split(/(?<=[.!?])\s+|\n+/)) {
    for (const [pattern, start] of VERBS) {
      const line = part.trim()
      if (pattern.test(line) && !line.endsWith('?')) return sentence(line.replace(pattern, start)).slice(0, 500)
    }
  }
  return null
}

export const sameMemory = (db: Db, content: string, exceptId?: string) =>
  [...db.memories.values()].find((m) => m.id !== exceptId && m.content.trim().toLowerCase() === content.trim().toLowerCase())

export function addMemory(db: Db, input: Pick<StoredMemory, 'content' | 'origin' | 'status' | 'sourceConversationId'> & { id?: string; at?: string }): StoredMemory {
  const at = input.at ?? new Date().toISOString()
  const memory: StoredMemory = {
    id: input.id ?? crypto.randomUUID(),
    content: input.content,
    origin: input.origin,
    status: input.status,
    sourceConversationId: input.sourceConversationId,
    createdAt: at,
    updatedAt: at,
  }
  db.memories.set(memory.id, memory)
  return memory
}

/** May this chat write memories? The global switch and temporary chats both say no. */
export const canRemember = (db: Db, conversationId: string) =>
  db.settings.memoryEnabled && db.conversations.get(conversationId)?.isTemporary === false

export function toMemory(db: Db, { sourceConversationId, ...memory }: StoredMemory): Memory {
  const chat = sourceConversationId ? db.conversations.get(sourceConversationId) : undefined
  return { ...memory, source: chat ? { conversationId: chat.id, title: chat.title } : null }
}
