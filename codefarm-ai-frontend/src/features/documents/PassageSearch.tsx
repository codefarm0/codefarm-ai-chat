/** Shows what a search in your files finds, and why, before any model is involved. */
import { AlertTriangle, Search } from 'lucide-react'
import { useId, useState } from 'react'
import { ApiError } from '@/api/client'
import { SEARCH_MIN_CHARS, usePassageSearch } from '@/api/queries'
import type { DocumentPassage } from '@/api/types'
import { Button } from '@/components/ui/button'
import { describeRanks, formatSimilarity, isMeaningOnly, locatePassage } from './describe'

function PassageCard({ passage: p }: { passage: DocumentPassage }) {
  const [open, setOpen] = useState(false)
  const long = p.text.length > 320
  const where = locatePassage(p)
  return (
    <li className="flex flex-col gap-1.5 rounded-[10px] border border-border-subtle p-3" data-testid="passage">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
        <span className="text-[13px] font-semibold [overflow-wrap:anywhere]">{p.fileName}</span>
        <span className="text-xs text-muted-foreground" data-testid="passage-ranks">
          {describeRanks(p)}
        </span>
      </div>
      {where && <span className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{where}</span>}
      {(isMeaningOnly(p) || p.similarity !== null) && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          {isMeaningOnly(p) && (
            <span className="rounded-md bg-muted px-1.5 py-0.5 font-medium text-foreground" data-testid="passage-meaning-only">
              Similar in meaning only · no matching words
            </span>
          )}
          {p.similarity !== null && <span data-testid="passage-similarity">{formatSimilarity(p.similarity)}</span>}
        </div>
      )}
      <p className="text-[13px] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{long && !open ? `${p.text.slice(0, 300).trimEnd()}…` : p.text}</p>
      {long && (
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="-my-1.5 flex h-11 items-center self-start text-xs font-medium text-accent-foreground underline underline-offset-2">
          {open ? 'Show less' : 'Show the whole passage'}
        </button>
      )}
    </li>
  )
}

export function PassageSearch() {
  const id = useId()
  const [text, setText] = useState('')
  const [asked, setAsked] = useState('')
  const search = usePassageSearch(asked)
  const result = asked ? search.data : undefined
  const question = text.trim()

  return (
    <section aria-labelledby={`${id}-title`} className="flex flex-col gap-3 rounded-2xl border border-border-subtle p-4">
      <div className="flex flex-col gap-1">
        <h2 id={`${id}-title`} className="text-[15px] font-semibold">
          Try a search
        </h2>
        <p className="text-[13px] text-muted-foreground">See which passages of your library fit a question best. No model writes an answer here.</p>
      </div>
      <form
        role="search"
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (question === asked) void search.refetch()
          else setAsked(question)
        }}
      >
        <label htmlFor={id} className="sr-only">
          Search your files
        </label>
        <input
          id={id}
          type="search"
          value={text}
          maxLength={500}
          autoComplete="off"
          placeholder="How do I keep members after a restart?"
          onChange={(e) => setText(e.target.value)}
          className="h-11 min-w-0 flex-1 rounded-xl border border-input bg-surface px-3 text-sm text-foreground outline-none placeholder:text-muted-foreground focus:border-ring"
        />
        <Button type="submit" className="h-11" disabled={question.length < SEARCH_MIN_CHARS || search.isFetching}>
          <Search aria-hidden />
          {search.isFetching ? 'Searching…' : 'Search'}
        </Button>
      </form>

      <p className="sr-only" aria-live="polite">
        {result && !search.isFetching ? `${result.items.length} ${result.items.length === 1 ? 'passage' : 'passages'} found.` : ''}
      </p>
      {search.isError && (
        <p role="alert" className="text-sm text-danger-foreground">
          {search.error instanceof ApiError ? search.error.message : 'Search failed. Try again.'}
        </p>
      )}
      {result && !result.byMeaning && (
        <p role="note" className="flex items-start gap-2 rounded-[10px] border border-warning-border bg-warning px-3 py-2.5 text-[13px] text-warning-foreground">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          Couldn’t reach the embedding model, so only exact words were searched. Start Ollama to search by meaning too.
        </p>
      )}
      {result && result.items.length > 0 && result.items.every(isMeaningOnly) && (
        <p role="note" data-testid="meaning-only-note" className="rounded-[10px] border border-border-subtle bg-muted px-3 py-2.5 text-[13px] text-muted-foreground">
          None of these passages share a word with your question. A search by meaning always returns the closest passages, even when none of them fit, and
          a similarity score can’t tell them apart: an unrelated word can score as high as a good question.
        </p>
      )}
      {result?.items.length === 0 && <p className="text-[13px] text-muted-foreground">Nothing found. Only files that are ready are searched.</p>}
      {result && result.items.length > 0 && (
        <ol className="flex flex-col gap-2" aria-label="Passages">
          {result.items.map((p) => (
            <PassageCard key={`${p.documentId}-${p.chunkIndex}`} passage={p} />
          ))}
        </ol>
      )}
    </section>
  )
}
