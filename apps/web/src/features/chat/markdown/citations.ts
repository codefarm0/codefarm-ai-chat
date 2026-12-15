/**
 * remark plugin: turns citation markers such as `[1]` into links to `#cite-1`, which the
 * Markdown renderer shows as source chips. Code is left alone, and so is text inside links.
 * A marker stuck to a word, as in `args[1]`, isn't a citation.
 */
interface Node {
  type: string
  value?: string
  url?: string
  children?: Node[]
}

const MARKER = /(?<![\w)])\[(\d{1,2})\]/g
const HREF = '#cite-'

export const markerOf = (href: string | undefined): number | null =>
  href?.startsWith(HREF) && /^\d{1,2}$/.test(href.slice(HREF.length)) ? Number(href.slice(HREF.length)) : null

export function splitMarkers(text: string): Node[] {
  const parts: Node[] = []
  let from = 0
  for (const match of text.matchAll(MARKER)) {
    if (match.index > from) parts.push({ type: 'text', value: text.slice(from, match.index) })
    parts.push({ type: 'link', url: `${HREF}${match[1]}`, children: [{ type: 'text', value: match[0] }] })
    from = match.index + match[0].length
  }
  if (from < text.length) parts.push({ type: 'text', value: text.slice(from) })
  return parts
}

function visit(node: Node) {
  if (!node.children || node.type === 'link' || node.type === 'linkReference') return
  node.children = node.children.flatMap((child) => {
    if (child.type === 'text' && child.value) return splitMarkers(child.value)
    visit(child)
    return [child]
  })
}

export const remarkCitations = () => visit
