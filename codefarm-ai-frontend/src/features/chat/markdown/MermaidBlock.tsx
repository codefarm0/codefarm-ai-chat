/**
 * A ```mermaid block drawn as a diagram, once the answer has finished it.
 *
 * Safe because a model wrote it: Mermaid runs with `securityLevel: 'strict'` (no scripts, no click
 * handlers, labels as text), labels are SVG text instead of HTML, and the SVG is sanitised again
 * before it is inserted. A diagram that doesn't parse is shown as code, with a note. Mermaid is
 * large, so it is loaded only when an answer has a diagram.
 */
import DOMPurify from 'dompurify'
import { Check, Copy, TriangleAlert } from 'lucide-react'
import { memo, useEffect, useState } from 'react'
import { CodeBlock } from './CodeBlock'

/** Diagrams longer than this aren't drawn: they would take seconds and be unreadable anyway. */
export const MAX_DIAGRAM_CHARS = 10_000

const cache = new Map<string, string>()
let counter = 0

/** The theme from the design tokens, as they are now: light or dark. */
function themeVariables() {
  const css = getComputedStyle(document.documentElement)
  const token = (name: string) => css.getPropertyValue(name).trim()
  return {
    background: token('--surface'),
    primaryColor: token('--accent'),
    primaryTextColor: token('--foreground'),
    primaryBorderColor: token('--primary'),
    secondaryColor: token('--surface'),
    tertiaryColor: token('--background'),
    lineColor: token('--muted-foreground'),
    textColor: token('--foreground'),
    fontFamily: 'inherit',
  }
}

/** Throws if the diagram doesn't parse. */
export async function drawDiagram(code: string): Promise<string> {
  if (code.length > MAX_DIAGRAM_CHARS) throw new Error('This diagram is too long to draw.')
  const variables = themeVariables()
  const key = `${JSON.stringify(variables)}\u0000${code}`
  const hit = cache.get(key)
  if (hit) return hit
  const { default: mermaid } = await import('mermaid')
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    theme: 'base',
    themeVariables: variables,
    htmlLabels: false,
    flowchart: { htmlLabels: false },
    maxTextSize: MAX_DIAGRAM_CHARS,
  })
  // Parsing first keeps Mermaid from drawing its own error picture into the page.
  await mermaid.parse(code)
  const id = `mermaid-${++counter}`
  try {
    const { svg } = await mermaid.render(id, code)
    const clean = DOMPurify.sanitize(svg, { USE_PROFILES: { svg: true, svgFilters: true } })
    cache.set(key, clean)
    return clean
  } finally {
    // Mermaid measures text in a hidden element, which it may leave behind after an error.
    document.getElementById(`d${id}`)?.remove()
  }
}

/** Mermaid's messages are long and technical. The first line is enough. */
const shortReason = (error: unknown) => {
  const text = error instanceof Error ? error.message : String(error)
  return text.split('\n')[0]?.slice(0, 160) || 'It has a syntax error.'
}

export const MermaidBlock = memo(function MermaidBlock({ code, streaming }: { code: string; streaming: boolean }) {
  const [state, setState] = useState<{ svg: string } | { error: string } | null>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (streaming) return
    let live = true
    drawDiagram(code)
      .then((svg) => live && setState({ svg }))
      .catch((error: unknown) => live && setState({ error: shortReason(error) }))
    return () => {
      live = false
    }
  }, [code, streaming])

  async function copy() {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      // Clipboard blocked: nothing to do.
    }
  }

  // Until it's drawn, and while the answer is still being written, the code is the diagram.
  if (streaming || state === null) return <CodeBlock code={code} lang="mermaid" streaming={streaming} />

  if ('error' in state) {
    return (
      <div data-testid="diagram-failed">
        <p role="status" className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
          <TriangleAlert className="size-3.5 shrink-0" aria-hidden />
          Couldn’t draw this diagram. {state.error}
        </p>
        <CodeBlock code={code} lang="mermaid" streaming={false} />
      </div>
    )
  }

  return (
    <figure className="my-1 overflow-hidden rounded-xl border border-border bg-surface" data-testid="diagram">
      <figcaption className="flex items-center justify-between border-b border-border-subtle py-1 pr-1 pl-3.5 text-xs text-muted-foreground">
        <span>Diagram</span>
        <button
          type="button"
          onClick={() => void copy()}
          aria-label={copied ? 'Diagram code copied' : 'Copy diagram code'}
          className="flex h-11 items-center gap-1.5 rounded-md px-2.5 hover:bg-muted"
        >
          {copied ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
          {copied ? 'Copied' : 'Copy code'}
        </button>
      </figcaption>
      <div role="img" aria-label="Diagram" className="overflow-x-auto p-3 [&_svg]:mx-auto [&_svg]:h-auto [&_svg]:max-w-full" dangerouslySetInnerHTML={{ __html: state.svg }} />
    </figure>
  )
})
