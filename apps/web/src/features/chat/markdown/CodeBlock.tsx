/**
 * A fenced code block: language label, Copy, and Shiki highlighting.
 * Highlighting waits until the block is complete, so a streaming block is never re-highlighted
 * per token. Shiki is loaded on demand and each result is cached.
 */
import { Check, Copy } from 'lucide-react'
import { memo, useEffect, useState } from 'react'

const cache = new Map<string, string>()
const THEME = 'github-dark-default'

async function highlight(code: string, lang: string): Promise<string> {
  const key = `${lang}\u0000${code}`
  const hit = cache.get(key)
  if (hit) return hit
  const { codeToHtml, bundledLanguages } = await import('shiki')
  // Shiki escapes the code it renders, so its output is safe to insert as HTML.
  const html = await codeToHtml(code, { lang: lang in bundledLanguages ? lang : 'text', theme: THEME })
  cache.set(key, html)
  return html
}

export const CodeBlock = memo(function CodeBlock({
  code,
  lang,
  streaming,
}: {
  code: string
  lang: string | undefined
  streaming: boolean
}) {
  const [html, setHtml] = useState<string | null>(() => cache.get(`${lang ?? 'text'}\u0000${code}`) ?? null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (streaming) return
    let live = true
    highlight(code, lang ?? 'text')
      .then((h) => live && setHtml(h))
      .catch(() => {
        // Unknown grammar or load failure: keep the plain block.
      })
    return () => {
      live = false
    }
  }, [code, lang, streaming])

  async function copy() {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      // Clipboard blocked: nothing to do.
    }
  }

  return (
    <figure className="code-block my-1 overflow-hidden rounded-xl bg-code" data-testid="code-block">
      <figcaption className="flex items-center justify-between bg-code-header py-1 pr-1 pl-3.5 font-mono text-xs text-code-muted">
        <span>{lang ?? 'text'}</span>
        <button
          type="button"
          onClick={() => void copy()}
          aria-label={copied ? 'Code copied' : 'Copy code'}
          className="flex h-11 items-center gap-1.5 rounded-md px-2.5 text-code-foreground hover:bg-code"
        >
          {copied ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </figcaption>
      {html && !streaming ? (
        <div className="code-block-body" dangerouslySetInnerHTML={{ __html: html }} />
      ) : (
        <pre className="code-block-body">
          <code>{code}</code>
        </pre>
      )}
    </figure>
  )
})
