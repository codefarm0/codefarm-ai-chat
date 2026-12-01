/** The system states from the "System states" mockup, shown inside an answer. */
import { AlertTriangle, RotateCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { AnswerView } from './useAnswer'

export function TypingDots() {
  return (
    <span aria-hidden className="flex gap-1">
      <span className="size-[7px] animate-pulse rounded-full bg-primary" />
      <span className="size-[7px] animate-pulse rounded-full bg-primary opacity-60 [animation-delay:150ms]" />
      <span className="size-[7px] animate-pulse rounded-full bg-primary opacity-30 [animation-delay:300ms]" />
    </span>
  )
}

export function QueuedNotice({ position, onCancel }: { position?: number; onCancel: () => void }) {
  const ahead = position && position > 0 ? ` · ${position} ${position === 1 ? 'answer' : 'answers'} ahead` : ''
  return (
    <div className="flex items-center gap-3 rounded-xl bg-background p-3.5" data-testid="queued-notice">
      <TypingDots />
      <span className="flex-1 text-sm">{ahead ? `Waiting for the model${ahead}` : 'Starting…'}</span>
      <Button variant="outline" size="sm" className="h-11 sm:h-[34px]" onClick={onCancel}>
        Cancel
      </Button>
    </div>
  )
}

export function ReconnectingNotice() {
  return (
    <div
      role="status"
      className="flex items-center gap-2.5 rounded-xl border border-warning-border bg-warning px-3.5 py-3 text-[13px] text-warning-foreground"
    >
      <RotateCw className="size-4 animate-spin [animation-duration:2s]" aria-hidden />
      Reconnecting… the answer keeps generating on the server.
    </div>
  )
}

function RetryButton({ onRetry, busy, label = 'Retry' }: { onRetry: () => void; busy: boolean; label?: string }) {
  return (
    <Button size="sm" className="h-11 self-start sm:h-9" onClick={onRetry} disabled={busy}>
      {label === 'Regenerate' && <RotateCw aria-hidden />}
      {busy ? 'Starting…' : label}
    </Button>
  )
}

/** Shown once an answer has ended in any way other than a clean finish. */
export function EndNotice({ view, onRetry, retrying }: { view: AnswerView; onRetry: () => void; retrying: boolean }) {
  if (view.status === 'failed' && view.error?.code === 'MODEL_UNAVAILABLE') {
    return (
      <div role="alert" className="flex flex-col gap-2.5 rounded-xl border border-danger-border bg-danger p-3.5">
        <span className="flex items-center gap-2 text-sm font-semibold text-danger-foreground">
          <AlertTriangle className="size-4" aria-hidden />
          Can’t reach the model
        </span>
        <span className="text-[13px] leading-normal">Start Ollama, then retry. Your message is saved.</span>
        <code className="self-start rounded-md border border-danger-border bg-surface px-2 py-1.5 font-mono text-xs">ollama serve</code>
        <RetryButton onRetry={onRetry} busy={retrying} />
      </div>
    )
  }
  if (view.status === 'failed') {
    return (
      <div role="alert" className="flex flex-col gap-2.5 rounded-xl border border-danger-border bg-danger p-3.5">
        <span className="flex items-center gap-2 text-sm font-semibold text-danger-foreground">
          <AlertTriangle className="size-4" aria-hidden />
          This answer failed
        </span>
        <span className="text-[13px] leading-normal">{view.error?.message ?? 'Something went wrong.'}</span>
        {(view.error?.retryable ?? true) && <RetryButton onRetry={onRetry} busy={retrying} />}
      </div>
    )
  }
  if (view.status === 'interrupted') {
    return (
      <div className="flex flex-wrap items-center gap-2 rounded-xl bg-background px-3.5 py-3" data-testid="interrupted-notice">
        <span className="flex-[1_1_160px] text-[13px] text-muted-foreground">
          {view.error?.message ?? 'This answer stopped when the server restarted.'}
        </span>
        <RetryButton onRetry={onRetry} busy={retrying} />
      </div>
    )
  }
  if (view.status === 'cancelled') {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-md bg-muted px-2 py-1 text-xs font-semibold text-muted-foreground" data-testid="stopped-badge">
          Stopped
        </span>
        <RetryButton onRetry={onRetry} busy={retrying} label="Regenerate" />
      </div>
    )
  }
  if (view.status === 'completed' && view.finishReason === 'length') {
    return <p className="text-[13px] text-muted-foreground">The answer reached the output limit for this model, so it ends here.</p>
  }
  return null
}
