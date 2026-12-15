/** Numbered sources: chips inside the answer, the list under it, and the preview both open. */
import { ExternalLink, FileText, Globe } from 'lucide-react'
import { createContext, useContext, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { ApiError } from '@/api/client'
import { useDocument } from '@/api/queries'
import type { CitationPart } from '@/api/types'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { hostOf } from './tools'

const CitationContext = createContext<CitationPart[]>([])
export const CitationProvider = CitationContext.Provider

/** Where a cited file is now. It may have been deleted since the answer was written. */
function DocumentLink({ documentId }: { documentId: string }) {
  const doc = useDocument(documentId, true)
  if (doc.error instanceof ApiError && doc.error.status === 404) {
    return <p className="text-[13px] text-muted-foreground">This file has been deleted. The quote above is from when the answer was written.</p>
  }
  if (!doc.data) return null
  if (doc.data.scope === 'chat') return <p className="text-[13px] text-muted-foreground">Attached in this chat. Other chats can’t use it.</p>
  return (
    <Link to={doc.data.projectId ? `/projects/${doc.data.projectId}` : '/documents'} className="flex min-h-11 items-center gap-1.5 text-[13px] font-medium text-primary underline underline-offset-2 sm:min-h-8">
      {doc.data.projectId ? 'Open the project’s files' : 'Open your documents'}
    </Link>
  )
}

export function SourceDetails({ citation: c }: { citation: CitationPart }) {
  const host = c.sourceType === 'web' ? hostOf(c.url) : null
  const Icon = c.sourceType === 'web' ? Globe : FileText
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-start gap-2">
        <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
        <div className="flex min-w-0 flex-col">
          <span className="font-semibold [overflow-wrap:anywhere]">{c.title}</span>
          <span className="text-xs text-muted-foreground">{[host, c.locator].filter(Boolean).join(' · ')}</span>
        </div>
      </div>
      {c.snippet && <blockquote className="border-l-[3px] border-border pl-3 text-[13px] leading-relaxed text-muted-foreground">{c.snippet}</blockquote>}
      {host && (
        <a href={c.url} target="_blank" rel="noopener noreferrer nofollow" className="flex min-h-11 items-center gap-1.5 text-[13px] font-medium text-primary underline underline-offset-2 sm:min-h-8">
          Open page
          <ExternalLink className="size-3.5" aria-hidden />
        </a>
      )}
      {c.sourceType === 'document' && <DocumentLink documentId={c.sourceId} />}
    </div>
  )
}

function SourcePopover({ citation, children }: { citation: CitationPart; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent aria-label={`Source ${citation.marker}`} data-testid="source-preview">
        <SourceDetails citation={citation} />
      </PopoverContent>
    </Popover>
  )
}

/** A marker with no matching source stays plain text: it never becomes a dead control. */
export function CitationChip({ marker }: { marker: number }) {
  const citation = useContext(CitationContext).find((c) => c.marker === marker)
  if (!citation) return <>[{marker}]</>
  return (
    <SourcePopover citation={citation}>
      <button
        type="button"
        aria-label={`Source ${marker}: ${citation.title}`}
        // The chip is small so it sits in the line; ::after makes the touch target bigger.
        className="relative mx-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-md bg-accent px-1 align-[2px] text-xs font-semibold text-accent-foreground after:absolute after:-inset-x-2 after:-inset-y-3 hover:brightness-95"
      >
        {marker}
      </button>
    </SourcePopover>
  )
}

export function Sources({ citations }: { citations: CitationPart[] }) {
  return (
    <ol className="flex flex-wrap gap-2" aria-label="Sources">
      {citations.map((c) => (
        <li key={c.marker} className="max-w-full">
          <SourcePopover citation={c}>
            <button type="button" className="flex min-h-11 max-w-full items-center gap-2 rounded-[9px] border border-border px-3 text-[13px] text-foreground hover:bg-muted sm:min-h-9">
              <span className="font-semibold text-accent-foreground">{c.marker}</span>
              <span className="max-w-64 truncate">{[c.title, c.sourceType === 'document' ? c.locator : null].filter(Boolean).join(' · ')}</span>
            </button>
          </SourcePopover>
        </li>
      ))}
    </ol>
  )
}
