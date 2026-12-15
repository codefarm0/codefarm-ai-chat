import { Search, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { SEARCH_MIN_CHARS, useConversationSearch } from '@/api/queries'
import { SEARCH_ID } from '../shortcuts/store'
import { highlight } from './highlight'

const DEBOUNCE_MS = 250

function useDebounced<T>(value: T, ms: number) {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return debounced
}

function Highlighted({ text, query }: { text: string; query: string }) {
  return (
    <>
      {highlight(text, query).map((part, i) =>
        part.match ? (
          <mark key={i} className="rounded-sm bg-accent px-0.5 text-accent-foreground">
            {part.text}
          </mark>
        ) : (
          <span key={i}>{part.text}</span>
        ),
      )}
    </>
  )
}

export function SearchInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="relative">
      <label htmlFor={SEARCH_ID} className="sr-only">
        Search chats
      </label>
      <Search className="pointer-events-none absolute top-3.5 left-3 size-4 text-muted-foreground" aria-hidden />
      <input
        id={SEARCH_ID}
        type="search"
        value={value}
        placeholder="Search chats"
        autoComplete="off"
        aria-keyshortcuts="/"
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && value) {
            // Clear first; a second Escape leaves the field to the global shortcuts.
            e.preventDefault()
            e.stopPropagation()
            onChange('')
          }
        }}
        className="h-11 w-full rounded-xl border border-input bg-surface pr-10 pl-9 text-sm text-foreground outline-none placeholder:text-muted-foreground focus:border-ring [&::-webkit-search-cancel-button]:hidden"
      />
      {value && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => {
            onChange('')
            document.getElementById(SEARCH_ID)?.focus()
          }}
          className="absolute top-0 right-0 flex size-11 items-center justify-center rounded-xl text-muted-foreground hover:text-foreground"
        >
          <X className="size-4" aria-hidden />
        </button>
      )}
    </div>
  )
}

/** Results for the sidebar search. Rendered in place of the conversation list. */
export function SearchResults({ query, onNavigate }: { query: string; onNavigate?: () => void }) {
  const q = useDebounced(query.trim(), DEBOUNCE_MS)
  const search = useConversationSearch(q)
  const waiting = query.trim() !== q || search.isFetching

  let body
  if (q.length < SEARCH_MIN_CHARS) {
    body = <p className="px-2.5 text-sm text-muted-foreground">Type at least {SEARCH_MIN_CHARS} characters.</p>
  } else if (search.isError) {
    body = (
      <p role="alert" className="px-2.5 text-sm text-danger-foreground">
        Search failed. Try again.
      </p>
    )
  } else if (search.data && search.data.items.length === 0 && !waiting) {
    body = <p className="px-2.5 text-sm text-muted-foreground">No chats match “{q}”.</p>
  } else {
    body = (
      <ul className="flex flex-col gap-0.5">
        {search.data?.items.map((hit) => (
          <li key={hit.conversation.id}>
            <Link
              to={`/c/${hit.conversation.id}`}
              onClick={onNavigate}
              className="flex min-h-11 flex-col gap-0.5 rounded-[10px] px-2.5 py-2 text-sm hover:bg-surface"
            >
              <span className="truncate font-medium">
                <Highlighted text={hit.conversation.title} query={search.data.query} />
                {hit.conversation.status === 'archived' && <span className="ml-1.5 text-xs font-normal text-muted-foreground">· Archived</span>}
              </span>
              {hit.messageId && (
                <span className="line-clamp-2 text-[13px] leading-snug text-muted-foreground">
                  <Highlighted text={hit.snippet} query={search.data.query} />
                </span>
              )}
            </Link>
          </li>
        ))}
      </ul>
    )
  }

  return (
    <section aria-label="Search results" aria-busy={waiting} className="flex flex-col gap-1" data-testid="search-results">
      <h2 className="px-2.5 pb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Results</h2>
      {/* Announced once per settled result, not on every keystroke. */}
      <p className="sr-only" aria-live="polite">
        {!waiting && search.data && q.length >= SEARCH_MIN_CHARS
          ? `${search.data.items.length} ${search.data.items.length === 1 ? 'chat' : 'chats'} found`
          : ''}
      </p>
      {body}
    </section>
  )
}
