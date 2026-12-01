/**
 * Splits Markdown into top-level blocks at blank lines, never inside a fenced code block.
 *
 * While an answer streams, only its last block changes. Rendering each block as its own
 * memoized component means earlier paragraphs and code blocks are parsed and highlighted
 * once, instead of on every token.
 */
const FENCE = /^ {0,3}(`{3,}|~{3,})/

export function splitBlocks(markdown: string): string[] {
  const blocks: string[] = []
  let current: string[] = []
  let fence: string | null = null

  const push = () => {
    if (current.length > 0) blocks.push(current.join('\n'))
    current = []
  }

  for (const line of markdown.split('\n')) {
    const match = FENCE.exec(line)
    if (fence) {
      current.push(line)
      // A fence closes with the same character, at least as long, and nothing after it.
      if (match && match[1]![0] === fence[0] && match[1]!.length >= fence.length && line.trim() === match[1]) fence = null
      continue
    }
    if (match) {
      fence = match[1]!
      current.push(line)
      continue
    }
    if (line.trim() === '') push()
    else current.push(line)
  }
  push()
  return blocks
}
