/** Splits text into plain and matched parts, for <mark>. Case-insensitive, every query word. */
export function highlight(text: string, query: string): Array<{ text: string; match: boolean }> {
  const terms = query
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  if (terms.length === 0) return [{ text, match: false }]
  const pattern = new RegExp(`(${terms.sort((a, b) => b.length - a.length).join('|')})`, 'gi')
  return text
    .split(pattern)
    .filter((part) => part.length > 0)
    .map((part) => ({ text: part, match: terms.some((t) => new RegExp(`^${t}$`, 'i').test(part)) }))
}
