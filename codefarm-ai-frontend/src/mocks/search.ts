/**
 * The mock's stand-in for Postgres full-text search. Every word of the query must start a word
 * somewhere in the conversation (title or any message, on any branch), and the snippet is cut
 * around the first match.
 */
import type { ContentPart, Conversation, ConversationSearchHit } from '@/api/types'

const SNIPPET_CHARS = 160
const LEAD_CHARS = 50
/** ASCII signs and spaces, like the server's search_words(). */
const WORD_BREAK = /[^a-z0-9\u0080-\uffff]+/

export interface SearchableMessage {
  id: string
  content: ContentPart[]
  createdAt: string
}

export const plainText = (content: ContentPart[]) =>
  content
    .map((p) => (p.type === 'text' ? p.text : ''))
    .join('')
    // Markdown punctuation makes snippets noisy; search on the words.
    .replace(/```[^\n]*\n?/g, ' ')
    .replace(/[`*_#>|]/g, '')
    .replace(/\s+/g, ' ')
    .trim()

export const queryTerms = (q: string) =>
  q
    .toLowerCase()
    .split(WORD_BREAK)
    .filter((t) => t.length > 0)

/** About SNIPPET_CHARS of text, starting a little before `index`, on word boundaries. */
export function snippetAround(text: string, index: number): string {
  let start = Math.max(0, index - LEAD_CHARS)
  if (start > 0) {
    const space = text.indexOf(' ', start)
    if (space !== -1 && space < index) start = space + 1
  }
  let end = Math.min(text.length, start + SNIPPET_CHARS)
  if (end < text.length) {
    const space = text.lastIndexOf(' ', end)
    if (space > index) end = space
  }
  return `${start > 0 ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`
}

/** One hit, or null if some term appears nowhere in the conversation. */
export function matchConversation(
  conversation: Conversation,
  messages: SearchableMessage[],
  q: string,
): ConversationSearchHit | null {
  const terms = queryTerms(q)
  if (terms.length === 0) return null
  const texts = [...messages]
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((m) => ({ id: m.id, text: plainText(m.content) }))
  const haystack = ` ${[conversation.title, ...texts.map((t) => t.text)].join(' ').toLowerCase().split(WORD_BREAK).join(' ')}`
  if (!terms.every((t) => haystack.includes(` ${t}`))) return null

  const phrase = terms.join(' ')
  for (const needle of [phrase, ...terms]) {
    for (const { id, text } of texts) {
      const index = text.toLowerCase().indexOf(needle)
      if (index !== -1) return { conversation, snippet: snippetAround(text, index), messageId: id }
    }
  }
  return { conversation, snippet: conversation.title, messageId: null }
}
