import { Check, ChevronDown, Clock, Copy, Layers, RotateCw, ThumbsDown, ThumbsUp } from 'lucide-react'
import { useId, useState } from 'react'
import type { CitationPart, FeedbackRating, Message, ReasoningPart, ToolCallPart } from '@/api/types'
import { Logo } from '@/components/Logo'
import { cn } from '@/lib/utils'
import { toastError } from '@/stores/toast'
import { useInspector } from '../inspector/store'
import { EndNotice, QueuedNotice, ReconnectingNotice, TypingDots } from './AnswerNotices'
import { ApprovalCard } from './ApprovalCard'
import { CitationProvider, Sources } from './Citations'
import { Markdown } from './markdown/Markdown'
import { ToolCard } from './ToolCard'
import { useChatActions } from './useChatActions'
import { isActive, useAnswer } from './useAnswer'
import { VersionSwitcher } from './VersionSwitcher'

/**
 * The model's reasoning, kept apart from the answer. Open while the model is thinking, so
 * the wait shows progress, and closed once the answer starts, unless the reader chose.
 */
function Reasoning({ parts, thinking }: { parts: ReasoningPart[]; thinking: boolean }) {
  const [choice, setChoice] = useState<boolean | null>(null)
  const id = useId()
  const open = choice ?? thinking
  const text = parts.map((p) => p.text).join('')
  const ms = parts.reduce((sum, p) => sum + (p.durationMs ?? 0), 0)
  const label = thinking ? 'Thinking…' : ms > 0 ? `Thought for ${Math.max(1, Math.round(ms / 1000))} seconds` : 'Reasoning'
  return (
    <div className="flex flex-col gap-2" data-testid="reasoning">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setChoice(!open)}
        className="flex min-h-11 w-fit items-center gap-1.5 rounded-lg border border-border-subtle bg-background px-2.5 text-[13px] text-muted-foreground hover:text-foreground sm:min-h-9"
      >
        <Clock className="size-3.5" aria-hidden />
        {label}
        <ChevronDown className={cn('size-3.5 transition-transform', open && 'rotate-180')} aria-hidden />
      </button>
      {open && (
        <div id={id} className="flex flex-col gap-2 rounded-[10px] bg-background px-3.5 py-3">
          <p className="text-sm leading-relaxed whitespace-pre-wrap text-muted-foreground">{text}</p>
          <p className="text-xs text-muted-foreground/80">Shown to you only. Reasoning is never sent back to the model.</p>
        </div>
      )}
    </div>
  )
}

/** Compact tool activity. The full tool cards arrive with F3. */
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

const iconButton =
  'flex size-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-40 sm:size-9'

function Feedback({ conversationId, message }: { conversationId: string; message: Message }) {
  const { rate } = useChatActions()
  const current = message.feedback ?? null
  const choose = (rating: FeedbackRating) =>
    void rate(conversationId, message.id, current === rating ? null : rating).catch(() => toastError('Couldn’t save your feedback.'))
  return (
    <>
      <button type="button" aria-label="Good answer" aria-pressed={current === 'up'} onClick={() => choose('up')} className={cn(iconButton, current === 'up' && 'text-primary')}>
        <ThumbsUp className={cn('size-4', current === 'up' && 'fill-current')} aria-hidden />
      </button>
      <button type="button" aria-label="Bad answer" aria-pressed={current === 'down'} onClick={() => choose('down')} className={cn(iconButton, current === 'down' && 'text-danger-foreground')}>
        <ThumbsDown className={cn('size-4', current === 'down' && 'fill-current')} aria-hidden />
      </button>
    </>
  )
}

export function AssistantMessage({
  message,
  conversationId,
  locked = false,
}: {
  message: Message
  conversationId: string
  /** An answer is being generated in this chat, so versions can't change. */
  locked?: boolean
}) {
  const view = useAnswer(message)
  const { stop, retry } = useChatActions()
  const [retrying, setRetrying] = useState(false)
  const [retryError, setRetryError] = useState<string | null>(null)

  const inspected = useInspector((s) => s.messageId === message.id)
  const inspect = useInspector((s) => s.toggle)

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
      className={cn('flex gap-3.5', inspected && 'rounded-sm bg-background shadow-[0_0_0_8px_var(--background),0_0_0_10px_var(--accent)]')}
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
        {tools
          .filter((t) => t.executionId !== view.pendingApproval?.executionId)
          .map((t) => (
            <ToolCard key={t.executionId} part={t} />
          ))}
        {view.pendingApproval && <ApprovalCard key={view.pendingApproval.executionId} approval={view.pendingApproval} />}
        {view.text && (
          <div data-testid="answer-text">
            <CitationProvider value={citations}>
              <Markdown source={view.text} streaming={active} />
            </CitationProvider>
          </div>
        )}
        {citations.length > 0 && <Sources citations={citations} />}
        <EndNotice view={view} onRetry={() => void onRetry()} retrying={retrying} />
        {retryError && (
          <p role="alert" className="text-[13px] text-danger-foreground">
            {retryError}
          </p>
        )}
        {!active && (view.text || message.siblings.ids.length > 1) && (
          <div className="flex flex-wrap items-center gap-0.5 text-xs text-muted-foreground" data-testid="answer-actions">
            {view.text && <CopyAnswer text={view.text} />}
            {view.status === 'completed' && (
              <button type="button" aria-label="Regenerate" disabled={locked || retrying} onClick={() => void onRetry()} className={iconButton}>
                <RotateCw className="size-4" aria-hidden />
              </button>
            )}
            {view.text && <Feedback conversationId={conversationId} message={message} />}
            {message.generationId && (
              <button
                type="button"
                aria-label="Under the hood"
                aria-pressed={inspected}
                data-inspect={message.id}
                onClick={() => inspect(message.id)}
                className={cn(iconButton, inspected && 'bg-accent text-accent-foreground')}
              >
                <Layers className="size-4" aria-hidden />
              </button>
            )}
            <VersionSwitcher conversationId={conversationId} message={message} kind="answer" disabled={locked} />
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
