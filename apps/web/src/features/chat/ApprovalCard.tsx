import { Wrench } from 'lucide-react'
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { ApiError } from '@/api/client'
import { Button } from '@/components/ui/button'
import { formatRemaining, toolName } from './tools'
import type { AnswerView } from './useAnswer'
import { useChatActions } from './useChatActions'

const LONG = 60

/** Ticks once a second. Kept in its own element, with live announcements off. */
function useRemaining(expiresAt: string) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  return Date.parse(expiresAt) - now
}

/**
 * A tool that changes data waits here for the user. The model is paused, and the request
 * expires on the server: the countdown only shows the deadline, it doesn't decide anything.
 */
export function ApprovalCard({ approval }: { approval: NonNullable<AnswerView['pendingApproval']> }) {
  const { approve, reject } = useChatActions()
  const id = useId()
  const section = useRef<HTMLElement>(null)
  const firstField = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null)
  const editButton = useRef<HTMLButtonElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [draft, setDraft] = useState<Record<string, string> | null>(null)
  const remaining = useRemaining(approval.expiresAt)
  const expired = remaining <= 0
  const args = Object.entries(approval.arguments)
  const editable = args.some(([, v]) => typeof v === 'string')
  const name = toolName(approval.name)

  // The message box is replaced while we wait. If that left focus nowhere, bring it here, to
  // the card and not to Approve, so a stray Enter can't approve anything.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (document.activeElement === document.body) section.current?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [])

  const editing = draft !== null
  useEffect(() => {
    if (editing) firstField.current?.focus()
  }, [editing])

  function stopEditing() {
    setDraft(null)
    setError(null)
    requestAnimationFrame(() => editButton.current?.focus())
  }

  async function run(action: () => Promise<unknown>) {
    setBusy(true)
    setError(null)
    try {
      // On success the stream moves on and this card goes away, so it stays busy until then.
      await action()
    } catch (e) {
      setBusy(false)
      setError(e instanceof ApiError ? e.message : 'Couldn’t reach the server. Try again.')
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (!draft) return void run(() => approve(approval.executionId))
    if (Object.values(draft).some((v) => !v.trim())) return setError('Fill in every field.')
    void run(() => approve(approval.executionId, { ...approval.arguments, ...draft }))
  }

  return (
    <section
      ref={section}
      tabIndex={-1}
      aria-labelledby={`${id}-title`}
      className="rounded-2xl border border-warning-border bg-warning p-4"
      data-testid="approval-card"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && editing) {
          e.preventDefault()
          e.stopPropagation()
          stopEditing()
        }
      }}
    >
      <form onSubmit={onSubmit} className="flex flex-col gap-3" noValidate>
        <div className="flex items-start gap-3">
          <span aria-hidden className="flex size-[34px] shrink-0 items-center justify-center rounded-[10px] bg-warning-border/50 text-warning-foreground">
            <Wrench className="size-[18px]" />
          </span>
          <div className="flex min-w-0 flex-col gap-0.5">
            <h2 id={`${id}-title`} className="text-[15px] font-semibold">
              Allow “{name}”?
            </h2>
            <p className="text-[13px] text-warning-foreground">
              {approval.reason ? `${approval.reason}. ` : ''}The model is paused until you decide.
            </p>
          </div>
        </div>

        {editing ? (
          <div className="flex flex-col gap-2.5">
            {args.map(([key, value], i) => {
              if (typeof value !== 'string') return null
              const shared = {
                value: draft[key] ?? '',
                onChange: (e: { target: { value: string } }) => setDraft({ ...draft, [key]: e.target.value }),
                className: 'rounded-[var(--radius-control)] border border-input bg-surface px-3 py-2.5 text-[15px] font-normal text-foreground outline-none focus:border-ring',
              }
              const ref = (el: HTMLInputElement | HTMLTextAreaElement | null) => {
                if (i === 0) firstField.current = el
              }
              return (
                <label key={key} className="flex flex-col gap-1.5 text-[13px] font-medium capitalize">
                  {key.replaceAll('_', ' ')}
                  {value.length > LONG || key === 'content' ? <textarea ref={ref} rows={4} {...shared} /> : <input ref={ref} {...shared} />}
                </label>
              )
            })}
          </div>
        ) : (
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-[10px] border border-warning-border bg-surface px-3 py-2.5 font-mono text-xs leading-relaxed">
            {args.map(([key, value]) => (
              <div key={key} className="contents">
                <dt className="text-warning-foreground">{key}</dt>
                <dd className="whitespace-pre-wrap [overflow-wrap:anywhere]">{typeof value === 'string' ? value : JSON.stringify(value)}</dd>
              </div>
            ))}
          </dl>
        )}

        {error && (
          <p role="alert" className="text-[13px] text-danger-foreground">
            {error}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" className="h-11 sm:h-10" disabled={busy || expired}>
            {editing ? 'Approve with changes' : 'Approve'}
          </Button>
          <Button variant="outline" className="h-11 sm:h-10" disabled={busy || expired} onClick={() => void run(() => reject(approval.executionId))}>
            Reject
          </Button>
          {editable && (
            <button
              ref={editButton}
              type="button"
              disabled={busy || expired}
              onClick={() => (editing ? stopEditing() : setDraft(Object.fromEntries(args.filter((a): a is [string, string] => typeof a[1] === 'string'))))}
              className="h-11 rounded-lg px-2 text-[13px] text-warning-foreground underline underline-offset-2 disabled:opacity-50 sm:h-10"
            >
              {editing ? 'Discard changes' : 'Edit first'}
            </button>
          )}
          <span role="timer" aria-live="off" className="ml-auto text-xs text-warning-foreground tabular-nums" data-testid="approval-expiry">
            {expired ? 'Expired' : `Expires in ${formatRemaining(remaining)}`}
          </span>
        </div>
      </form>
    </section>
  )
}

/** Takes the message box's place while a decision is pending (Tools mockup). */
export function WaitingBar({ tool, onCancel }: { tool: string; onCancel: () => void }) {
  return (
    <div className="flex min-h-[60px] flex-wrap items-center gap-2.5 rounded-[var(--radius-composer)] border border-border bg-background px-4 py-2 text-sm text-muted-foreground" data-testid="waiting-bar">
      <span className="flex-1">Waiting for your decision on “{toolName(tool)}”</span>
      <Button variant="outline" className="h-11 rounded-full sm:h-9" onClick={onCancel}>
        Cancel answer
      </Button>
    </div>
  )
}
