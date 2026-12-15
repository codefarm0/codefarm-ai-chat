import { AlertTriangle, Ban, Check, ChevronDown, FileText, Globe, LoaderCircle } from 'lucide-react'
import { useId, useState } from 'react'
import type { ToolCallPart } from '@/api/types'
import { cn } from '@/lib/utils'
import { hostOf, toolSummary, toolTitle } from './tools'

function StatusIcon({ status }: { status: ToolCallPart['status'] }) {
  const circle = 'flex size-[22px] shrink-0 items-center justify-center rounded-full'
  if (status === 'succeeded') {
    return (
      <span aria-hidden className={cn(circle, 'bg-primary text-primary-foreground')}>
        <Check className="size-3.5" strokeWidth={3} />
      </span>
    )
  }
  if (status === 'failed') return <AlertTriangle aria-hidden className="size-[18px] shrink-0 text-danger-foreground" />
  if (status === 'rejected' || status === 'expired') return <Ban aria-hidden className="size-[18px] shrink-0 text-muted-foreground" />
  return <LoaderCircle aria-hidden className="size-[18px] shrink-0 animate-spin text-primary [animation-duration:1.5s]" />
}

/** One tool call: what it did, how it ended, and its results or arguments on request. */
export function ToolCard({ part }: { part: ToolCallPart }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const summary = toolSummary(part)
  const args = Object.entries(part.arguments)
  const results = part.results ?? []
  return (
    <div className="overflow-hidden rounded-[var(--radius-card)] border border-border-subtle" data-testid="tool-card" data-tool={part.name} data-status={part.status}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        className="flex min-h-12 w-full items-center gap-2.5 bg-background px-3.5 py-2 text-left text-sm hover:bg-muted"
      >
        <StatusIcon status={part.status} />
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
          <span className={cn('font-semibold', part.status === 'failed' && 'text-danger-foreground')}>{toolTitle(part)}</span>
          {summary && <span className="text-muted-foreground"> · {summary}</span>}
        </span>
        <ChevronDown className={cn('size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} aria-hidden />
      </button>
      {open && (
        <div id={id} className="flex flex-col gap-2 border-t border-border-subtle px-3.5 py-2.5 text-[13px]">
          {results.length > 0 && (
            <ul className="flex flex-col">
              {results.map((r, i) => {
                const host = hostOf(r.url)
                const Icon = host ? Globe : FileText
                return (
                  <li key={i} className="flex min-h-9 items-center gap-2.5">
                    <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                    {host ? (
                      <a href={r.url} target="_blank" rel="noopener noreferrer nofollow" className="flex min-h-11 min-w-0 flex-1 items-center hover:underline sm:min-h-9">
                        <span className="truncate">{r.title}</span>
                      </a>
                    ) : (
                      <span className="min-w-0 flex-1 truncate">{r.title}</span>
                    )}
                    <span className="shrink-0 text-muted-foreground">{host ?? r.locator}</span>
                  </li>
                )
              })}
            </ul>
          )}
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 font-mono text-xs">
            <dt className="text-muted-foreground">tool</dt>
            <dd className="[overflow-wrap:anywhere]">{part.name}</dd>
            {args.map(([key, value]) => (
              <div key={key} className="contents">
                <dt className="text-muted-foreground">{key}</dt>
                <dd className="whitespace-pre-wrap [overflow-wrap:anywhere]">{typeof value === 'string' ? value : JSON.stringify(value)}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </div>
  )
}
