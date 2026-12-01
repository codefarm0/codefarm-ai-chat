import { Check, ChevronDown, Clock, Copy, Wrench } from 'lucide-react'
import { useState } from 'react'
import type { CitationPart, Message, ReasoningPart, ToolCallPart } from '@/api/types'
import { Logo } from '@/components/Logo'
import { Button } from '@/components/ui/button'
import { EndNotice, QueuedNotice, ReconnectingNotice, TypingDots } from './AnswerNotices'
import { Markdown } from './markdown/Markdown'
import { useChatActions } from './useChatActions'
import { isActive, useAnswer, type AnswerView } from './useAnswer'

function Reasoning({ parts, thinking }: { parts: ReasoningPart[]; thinking: boolean }) {
  const text = parts.map((p) => p.text).join('')
  const ms = parts.reduce((sum, p) => sum + (p.durationMs ?? 0), 0)
  const label = thinking ? 'Thinking…' : ms > 0 ? `Thought for ${Math.max(1, Math.round(ms / 1000))} seconds` : 'Reasoning'
  return (
    <details className="group">
      <summary className="flex min-h-9 w-fit cursor-pointer list-none items-center gap-1.5 rounded-lg border border-border-subtle bg-background px-2.5 text-[13px] text-muted-foreground [&::-webkit-details-marker]:hidden">
        <Clock className="size-3.5" aria-hidden />
        {label}
        <ChevronDown className="size-3.5 transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <p className="mt-2 rounded-[10px] bg-background px-3.5 py-3 text-sm leading-relaxed whitespace-pre-wrap text-muted-foreground">{text}</p>
    </details>
  )
}

/** Compact tool activity. The full tool cards arrive with F3. */
function ToolLine({ part }: { part: ToolCallPart }) {
  const state: Record<ToolCallPart['status'], string> = {
    requested: 'requested',
    awaiting_approval: 'waiting for approval',
    running: 'running…',
    succeeded: 'done',
    failed: 'failed',
    rejected: 'rejected',
    expired: 'expired',
  }
  return (
    <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
      <Wrench className="size-3.5" aria-hidden />
      <code className="font-mono text-foreground">{part.name}</code>
      <span>{state[part.status]}</span>
      {part.summary && <span>· {part.summary}</span>}
    </div>
  )
}

function Approval({ view }: { view: AnswerView }) {
  const { decide } = useChatActions()
  const [busy, setBusy] = useState(false)
  const approval = view.pendingApproval
  if (!approval) return null
  const choose = async (approve: boolean) => {
    setBusy(true)
    try {
      await decide(approval.executionId, approve)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-warning-border bg-warning p-3.5 text-sm text-warning-foreground">
      <span className="flex-[1_1_200px]">
        Allow <code className="font-mono">{approval.name}</code>? {approval.reason}
      </span>
      <Button size="sm" className="h-11 sm:h-9" disabled={busy} onClick={() => void choose(true)}>
        Approve
      </Button>
      <Button size="sm" variant="outline" className="h-11 sm:h-9" disabled={busy} onClick={() => void choose(false)}>
        Reject
      </Button>
    </div>
  )
}

function Sources({ citations }: { citations: CitationPart[] }) {
  return (
    <ol className="flex flex-wrap gap-2" aria-label="Sources">
      {citations.map((c) => (
        <li key={c.marker}>
          <a
            href={c.url && /^https?:/i.test(c.url) ? c.url : undefined}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="flex min-h-9 items-center gap-2 rounded-[9px] border border-border px-3 text-[13px] text-foreground"
          >
            <span className="font-semibold text-accent-foreground">{c.marker}</span>
            <span className="max-w-64 truncate">{c.title}</span>
          </a>
        </li>
      ))}
    </ol>
  )
}

function CopyAnswer({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      aria-label={copied ? 'Answer copied' : 'Copy answer'}
      onClick={() =>
        void navigator.clipboard
          .writeText(text)
          .then(() => {
            setCopied(true)
            setTimeout(() => setCopied(false), 1500)
          })
          .catch(() => {})
      }
      className="flex size-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground sm:size-9"
    >
      {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
    </button>
  )
}

export function AssistantMessage({ message, conversationId }: { message: Message; conversationId: string }) {
  const view = useAnswer(message)
  const { stop, retry } = useChatActions()
  const [retrying, setRetrying] = useState(false)
  const [retryError, setRetryError] = useState<string | null>(null)

  const active = isActive(view.status)
  const reasoning = view.content.filter((p): p is ReasoningPart => p.type === 'reasoning')
  const tools = view.content.filter((p): p is ToolCallPart => p.type === 'tool_call')
  const citations = view.content.filter((p): p is CitationPart => p.type === 'citation')
  const lastPart = view.content[view.content.length - 1]
  const thinking = active && lastPart?.type === 'reasoning'
  const writing = view.status === 'running' && lastPart?.type === 'text'

  async function onRetry() {
    setRetrying(true)
    setRetryError(null)
    try {
      await retry(conversationId, message.id)
    } catch {
      setRetryError('Couldn’t start a new answer. Try again in a moment.')
    } finally {
      setRetrying(false)
    }
  }

  const onStop = () => {
    if (message.generationId) void stop(message.generationId)
  }

  return (
    <article
      className="flex gap-3.5"
      aria-label="Answer"
      aria-live="polite"
      aria-busy={active}
      data-testid="assistant-message"
      data-status={view.status}
      data-chars={view.text.length}
    >
      <Logo className="mt-0.5 size-[30px] shrink-0 rounded-[9px]" size={16} />
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        {view.status === 'queued' && <QueuedNotice position={view.queuePosition} onCancel={onStop} />}
        {view.reconnecting && <ReconnectingNotice />}
        {view.status === 'running' && !writing && !thinking && (
          <span className="flex items-center gap-2 text-[13px] text-muted-foreground">
            <TypingDots />
            Working…
          </span>
        )}
        {writing && (
          <span className="flex items-center gap-2 text-[13px] text-muted-foreground" data-testid="generating">
            <span aria-hidden className="size-2 animate-pulse rounded-full bg-primary" />
            Generating
          </span>
        )}
        {reasoning.length > 0 && <Reasoning parts={reasoning} thinking={thinking} />}
        {tools.map((t) => (
          <ToolLine key={t.executionId} part={t} />
        ))}
        <Approval view={view} />
        {view.text && (
          <div data-testid="answer-text">
            <Markdown source={view.text} streaming={active} />
          </div>
        )}
        {citations.length > 0 && <Sources citations={citations} />}
        <EndNotice view={view} onRetry={() => void onRetry()} retrying={retrying} />
        {retryError && (
          <p role="alert" className="text-[13px] text-danger-foreground">
            {retryError}
          </p>
        )}
        {!active && view.text && (
          <div className="flex flex-wrap items-center gap-0.5 text-xs text-muted-foreground">
            <CopyAnswer text={view.text} />
            <span className="ml-auto" data-testid="answer-meta">
              {[view.modelId, view.usage ? `${view.usage.completionTokens} tokens` : null, citations.length ? `${citations.length} sources` : null]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </div>
        )}
      </div>
    </article>
  )
}
