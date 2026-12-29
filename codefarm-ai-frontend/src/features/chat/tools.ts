/** Wording for tool activity. Tools the app doesn't know, such as MCP ones, show their own name. */
import type { ToolCallPart } from '@/api/types'

interface ToolText {
  name: string
  running: string
  done: string
  /** Argument worth showing in the one-line summary */
  subject?: string
}

const TOOLS: Record<string, ToolText> = {
  calculator: { name: 'Calculator', running: 'Calculating', done: 'Calculated', subject: 'expression' },
  current_time: { name: 'Time', running: 'Checking the time', done: 'Checked the time', subject: 'timeZone' },
  model_info: { name: 'Model info', running: 'Looking up the model', done: 'Looked up the model' },
  web_search: { name: 'Web search', running: 'Searching the web', done: 'Searched the web', subject: 'query' },
  read_page: { name: 'Read page', running: 'Reading a page', done: 'Read page', subject: 'url' },
  document_search: { name: 'File search', running: 'Searching your files', done: 'Searched your files', subject: 'query' },
  save_memory: { name: 'Save memory', running: 'Saving to memory', done: 'Saved to memory', subject: 'content' },
  save_note: { name: 'Save note', running: 'Saving the note', done: 'Saved note', subject: 'title' },
}

/** MCP tools are named server__tool: shown as “tool (server)”. */
export function toolName(name: string): string {
  const known = TOOLS[name]?.name
  if (known) return known
  const at = name.indexOf('__')
  return at > 0 ? `${name.slice(at + 2)} (${name.slice(0, at)})` : name
}

export function toolTitle(part: Pick<ToolCallPart, 'name' | 'status'>): string {
  const text = TOOLS[part.name]
  const name = toolName(part.name)
  switch (part.status) {
    case 'requested':
    case 'running':
      return text?.running ?? `Running ${name}`
    case 'awaiting_approval':
      return `${name} is waiting for you`
    case 'succeeded':
      return text?.done ?? `Ran ${name}`
    case 'failed':
      return `${name} failed`
    case 'rejected':
      return `${name} rejected`
    case 'expired':
      return `${name} expired`
  }
}

/** Host and path of an http(s) URL, or null. */
export function shortUrl(url: string): string | null {
  try {
    const u = new URL(url)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
    return `${u.host.replace(/^www\./, '')}${u.pathname === '/' ? '' : u.pathname}`
  } catch {
    return null
  }
}

export const hostOf = (url: string | undefined) => (url ? (shortUrl(url)?.split('/')[0] ?? null) : null)

export function formatDuration(ms: number): string {
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`
}

/** “query” · 3 results · 1.2 s */
export function toolSummary(part: ToolCallPart): string {
  const key = TOOLS[part.name]?.subject
  const value = key ? part.arguments[key] : undefined
  const subject = typeof value === 'string' ? (key === 'url' ? (shortUrl(value) ?? value) : `“${value}”`) : null
  const ran = part.status === 'succeeded' || part.status === 'failed'
  return [subject, part.summary, ran && part.durationMs !== undefined ? formatDuration(part.durationMs) : null].filter(Boolean).join(' · ')
}

/** Time left as m:ss, never negative. */
export function formatRemaining(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
