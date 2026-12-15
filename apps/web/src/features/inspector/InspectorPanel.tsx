/** Under the hood: what went into an answer, how long it took, and what it cited. */
import { AlertTriangle, Check, Copy, X } from 'lucide-react'
import { useState } from 'react'
import { useAssistants, useGenerationDetails } from '@/api/queries'
import type { CitationPart, Generation, Message } from '@/api/types'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'
import { SourceDetails } from '../chat/Citations'
import { formatDuration } from '../chat/tools'
import { useAnswer } from '../chat/useAnswer'
import { formatTokens, LAYERS, layerDetail, phases, promptTokens, segments } from './describe'

const heading = 'text-sm font-semibold'

function TruncationNote({ g }: { g: Generation }) {
  const counted = g.usage?.promptTokens
  const estimate = g.contextManifest?.estimatedPromptTokens
  if (g.truncation == null || counted === undefined || estimate === undefined) {
    return <p className="rounded-[10px] bg-muted px-3 py-2.5 text-[13px] text-muted-foreground">Ollama reports its token count when the answer finishes. That shows whether the prompt was cut.</p>
  }
  if (g.truncation === 'suspected') {
    return (
      <p role="note" className="flex items-start gap-2.5 rounded-[10px] border border-warning-border bg-warning px-3 py-2.5 text-[13px] leading-normal text-warning-foreground" data-testid="truncation">
        <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
        <span>
          This prompt was probably cut. Ollama counted {formatTokens(counted)} tokens, but about {formatTokens(estimate)} were sent. The answer may be missing the start of the conversation.
        </span>
      </p>
    )
  }
  return (
    <p className="flex items-start gap-2.5 rounded-[10px] bg-accent px-3 py-2.5 text-[13px] leading-normal text-accent-foreground" data-testid="truncation">
      <Check className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>
        No truncation. Ollama counted {formatTokens(counted)} prompt tokens against an estimate of {formatTokens(estimate)}.
      </span>
    </p>
  )
}

function Context({ g }: { g: Generation }) {
  const m = g.contextManifest
  if (!m) return <p className="text-sm text-muted-foreground">The context is recorded when the model starts.</p>
  const row = 'flex min-h-9 items-center gap-2.5 border-b border-border-subtle text-[13px]'
  return (
    <section className="flex flex-col gap-3" aria-label="Context window">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className={heading}>Context window</h3>
        <span className="text-[13px] text-muted-foreground" data-testid="context-total">
          {formatTokens(promptTokens(g) ?? 0)} of {formatTokens(m.contextWindow)} tokens
        </span>
      </div>
      {/* The list below says the same thing in text. */}
      <div aria-hidden className="flex h-3.5 overflow-hidden rounded-full bg-muted">
        {segments(m).map((s) => (
          <span key={s.key} className={s.className} style={{ width: `${s.percent}%` }} />
        ))}
      </div>
      <ul className="flex flex-col" data-testid="context-layers">
        {m.layers.map((l) => (
          <li key={l.kind} className={row}>
            <span aria-hidden className={cn('size-2.5 rounded-[3px]', LAYERS[l.kind].swatch)} />
            <span className="flex-1">{LAYERS[l.kind].name}</span>
            <span className="text-muted-foreground">{layerDetail(l, g.promptVersion)}</span>
            <span className="w-14 text-right font-mono text-xs">{formatTokens(l.tokens)}</span>
          </li>
        ))}
        <li className={row}>
          <span aria-hidden className="hatch size-2.5 rounded-[3px]" />
          <span className="flex-1">Reserved for the answer</span>
          <span className="w-14 text-right font-mono text-xs">{formatTokens(m.reservedOutputTokens)}</span>
        </li>
      </ul>
      <TruncationNote g={g} />
    </section>
  )
}

function Stats({ g }: { g: Generation }) {
  const u = g.usage
  const queue = phases(g)[0]
  const stats = [
    ['Queue wait', queue ? formatDuration(queue.ms) : null],
    ['First token', u?.timeToFirstTokenMs !== undefined ? formatDuration(u.timeToFirstTokenMs) : null],
    ['Answer speed', u?.tokensPerSecond !== undefined ? `${Math.round(u.tokensPerSecond)} tok/s` : null],
    ['Answer length', u ? `${formatTokens(u.completionTokens)} tokens` : null],
  ]
  return (
    <section className="flex flex-col gap-2.5">
      <h3 className={heading}>Generation</h3>
      <dl className="grid grid-cols-2 gap-2.5">
        {stats.map(([label, value]) => (
          <div key={label} className="rounded-[10px] border border-border-subtle px-3 py-2.5">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="mt-0.5 font-display text-base font-semibold">{value ?? '–'}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

function RequestDetails({ g }: { g: Generation }) {
  const [copied, setCopied] = useState(false)
  const assistant = useAssistants().data?.find((a) => a.id === g.assistantId)
  const rows = [
    ['assistant', g.assistantId ? (assistant?.name ?? 'deleted') : 'General'],
    ['model', g.options?.runtimeModel ?? g.modelId],
    ['num_ctx', g.options?.numCtx],
    ['keep_alive', g.options?.keepAlive],
    ['prompt', g.promptVersion],
    ['generation', g.id],
  ].filter(([, v]) => v !== undefined && v !== null)
  return (
    <section className="flex flex-col gap-2">
      <h3 className={heading}>Request details</h3>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-[10px] bg-code p-3 font-mono text-xs leading-relaxed text-code-foreground">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-code-muted">{k}</dt>
            <dd className="[overflow-wrap:anywhere]">{v}</dd>
          </div>
        ))}
      </dl>
      <Button
        variant="outline"
        className="h-11 self-start sm:h-9"
        onClick={() =>
          void navigator.clipboard
            .writeText(JSON.stringify(g, null, 2))
            .then(() => {
              setCopied(true)
              setTimeout(() => setCopied(false), 1500)
            })
            .catch(() => {})
        }
      >
        {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
        {copied ? 'Copied' : 'Copy as JSON'}
      </Button>
    </section>
  )
}

function Timing({ g }: { g: Generation }) {
  const list = phases(g)
  const total = list.reduce((sum, p) => sum + p.ms, 0)
  if (list.length === 0) return <p className="text-sm text-muted-foreground">Timing is recorded when the model starts.</p>
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between">
        <h3 className={heading}>Where the time went</h3>
        <span className="text-[13px] text-muted-foreground">{formatDuration(total)} in total</span>
      </div>
      <ul className="flex flex-col gap-3" data-testid="timing-phases">
        {list.map((p) => (
          <li key={p.name} className="flex flex-col gap-1.5 text-[13px]">
            <span className="flex justify-between">
              {p.name}
              <span className="font-mono text-xs">{formatDuration(p.ms)}</span>
            </span>
            <span aria-hidden className="h-2 overflow-hidden rounded-full bg-muted">
              <span className="block h-full rounded-full bg-primary" style={{ width: `${total > 0 ? (p.ms / total) * 100 : 0}%` }} />
            </span>
          </li>
        ))}
      </ul>
      <p className="text-[13px] leading-normal text-muted-foreground">Reading the prompt includes loading the model if it wasn’t in memory. It grows with the size of the context.</p>
    </section>
  )
}

function SourcesTab({ g, citations }: { g: Generation; citations: CitationPart[] }) {
  const passages = g.contextManifest?.layers.find((l) => l.kind === 'document_passages')?.included ?? 0
  const cited = citations.filter((c) => c.sourceType === 'document').length
  return (
    <section className="flex flex-col gap-3">
      <h3 className={heading}>Sources</h3>
      {passages > 0 && (
        <p className="text-[13px] text-muted-foreground">
          {passages} {passages === 1 ? 'passage' : 'passages'} from your files {passages === 1 ? 'was' : 'were'} in the prompt. The answer cites {cited}.
        </p>
      )}
      {citations.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">This answer cites no sources.</p>
      ) : (
        <ol className="flex flex-col gap-3">
          {citations.map((c) => (
            <li key={c.marker} className="flex gap-2.5 rounded-[var(--radius-card)] border border-border-subtle p-3 text-sm">
              <span className="font-semibold text-accent-foreground">{c.marker}</span>
              <SourceDetails citation={c} />
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

export function InspectorPanel({ message, onClose }: { message: Message; onClose: () => void }) {
  const generation = useGenerationDetails(message.generationId)
  const view = useAnswer(message)
  const citations = view.content.filter((p): p is CitationPart => p.type === 'citation')
  const g = generation.data
  return (
    <div className="flex h-full w-full flex-col gap-4 overflow-y-auto border-l border-border-subtle bg-surface px-5 pt-3 pb-16 text-foreground" data-testid="inspector">
      <div className="flex items-center justify-between">
        <h2 className="font-display text-lg font-semibold">Under the hood</h2>
        <button type="button" aria-label="Close panel" onClick={onClose} className="-mr-2 flex size-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted">
          <X className="size-[18px]" aria-hidden />
        </button>
      </div>
      {generation.isError && (
        <p role="alert" className="text-sm text-danger-foreground">
          Couldn’t load the details of this answer.
        </p>
      )}
      {generation.isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
      {g && (
        <Tabs defaultValue="context" className="flex flex-col gap-5">
          <TabsList aria-label="Under the hood sections">
            <TabsTrigger value="context">Context</TabsTrigger>
            <TabsTrigger value="timing">Timing</TabsTrigger>
            <TabsTrigger value="sources">Sources</TabsTrigger>
          </TabsList>
          <TabsContent value="context">
            <Context g={g} />
            <Stats g={g} />
            <RequestDetails g={g} />
          </TabsContent>
          <TabsContent value="timing">
            <Timing g={g} />
          </TabsContent>
          <TabsContent value="sources">
            <SourcesTab g={g} citations={citations} />
          </TabsContent>
        </Tabs>
      )}
    </div>
  )
}
