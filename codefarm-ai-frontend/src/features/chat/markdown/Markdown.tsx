/**
 * Safe Markdown for model output, which is untrusted:
 * - Raw HTML is not rendered (react-markdown escapes it; no rehype-raw).
 * - Images are never loaded. A remote image could track the reader or leak data in its URL,
 *   so it is shown as a labelled link the user can open on purpose.
 * - Links keep only http(s) and mailto URLs (react-markdown's default transform drops
 *   `javascript:` and friends) and open in a new tab without a referrer.
 * Blocks are memoized: only the block that is still streaming re-renders.
 */
import { ImageOff } from 'lucide-react'
import { isValidElement, memo, useMemo, type ReactElement, type ReactNode } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { CitationChip } from '../Citations'
import { splitBlocks } from './blocks'
import { markerOf, remarkCitations } from './citations'
import { CodeBlock } from './CodeBlock'
import { MermaidBlock } from './MermaidBlock'

const SAFE_URL = /^(https?:|mailto:)/i

function textOf(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children)
  return ''
}

function components(streaming: boolean): Components {
  return {
    pre({ children }) {
      const code = (Array.isArray(children) ? children[0] : children) as ReactElement<{ className?: string; children?: ReactNode }>
      const lang = /language-([\w+#-]+)/.exec(code?.props?.className ?? '')?.[1]
      const text = textOf(code?.props?.children).replace(/\n$/, '')
      if (lang === 'mermaid') return <MermaidBlock code={text} streaming={streaming} />
      return <CodeBlock code={text} lang={lang} streaming={streaming} />
    },
    img({ src, alt }) {
      const url = typeof src === 'string' ? src : ''
      const label = alt ? `Image not loaded: ${alt}` : 'Image not loaded'
      return (
        <span className="inline-flex items-center gap-1.5 rounded-md border border-border px-2 py-0.5 text-sm text-muted-foreground" data-testid="blocked-image">
          <ImageOff className="size-3.5" aria-hidden />
          {SAFE_URL.test(url) ? (
            <a href={url} target="_blank" rel="noopener noreferrer nofollow">
              {label}
            </a>
          ) : (
            label
          )}
        </span>
      )
    },
    a({ href, children }) {
      const marker = markerOf(href)
      if (marker !== null) return <CitationChip marker={marker} />
      if (!href || !SAFE_URL.test(href)) return <span>{children}</span>
      return (
        <a href={href} target="_blank" rel="noopener noreferrer nofollow">
          {children}
        </a>
      )
    },
    table({ children }) {
      return (
        <div className="overflow-x-auto">
          <table>{children}</table>
        </div>
      )
    },
  }
}

const PLUGINS = [remarkGfm, remarkCitations]
const STATIC = components(false)
const STREAMING = components(true)

const Block = memo(function Block({ source, streaming }: { source: string; streaming: boolean }) {
  return (
    <ReactMarkdown remarkPlugins={PLUGINS} components={streaming ? STREAMING : STATIC}>
      {source}
    </ReactMarkdown>
  )
})

export function Markdown({ source, streaming = false }: { source: string; streaming?: boolean }) {
  const blocks = useMemo(() => splitBlocks(source), [source])
  return (
    <div className="markdown">
      {blocks.map((block, i) => (
        // Index keys are right here: blocks only ever grow at the end while streaming.
        <Block key={i} source={block} streaming={streaming && i === blocks.length - 1} />
      ))}
    </div>
  )
}
