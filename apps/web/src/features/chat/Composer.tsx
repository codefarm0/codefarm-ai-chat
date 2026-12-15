import { ArrowUp } from 'lucide-react'
import { useEffect, useRef, type FormEvent, type KeyboardEvent } from 'react'
import { cn } from '@/lib/utils'
import { useComposerStore } from '@/stores/composer'
import { COMPOSER_ID } from '../shortcuts/store'

const MAX_HEIGHT = 200

export function Composer({
  draftKey,
  busy,
  sending,
  onSend,
  onStop,
  placeholder = 'Ask a follow-up…',
  large = false,
}: {
  /** Conversation id, or NEW_CHAT */
  draftKey: string
  /** An answer is being generated: the button becomes Stop. */
  busy: boolean
  /** A send is in flight. */
  sending: boolean
  onSend: (text: string) => void
  onStop: () => void
  placeholder?: string
  large?: boolean
}) {
  const text = useComposerStore((s) => s.drafts[draftKey] ?? '')
  const error = useComposerStore((s) => s.errors[draftKey])
  const setDraft = useComposerStore((s) => s.setDraft)
  const setError = useComposerStore((s) => s.setError)
  const ref = useRef<HTMLTextAreaElement>(null)

  // Grow with the text, up to a limit, then scroll.
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, MAX_HEIGHT)}px`
  }, [text])

  useEffect(() => {
    ref.current?.focus()
  }, [draftKey])

  // Stop is replaced by Send when the answer ends. If Stop had focus, keep the keyboard user
  // in the message box instead of losing focus to the page.
  useEffect(() => {
    if (!busy && (document.activeElement === document.body || document.activeElement === null)) ref.current?.focus()
  }, [busy])

  const canSend = text.trim().length > 0 && !busy && !sending

  function submit(e?: FormEvent) {
    e?.preventDefault()
    if (canSend) onSend(text.trim())
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      submit()
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <form
        onSubmit={submit}
        className={cn(
          'flex flex-col gap-2 rounded-[var(--radius-composer)] border bg-surface py-3 pr-3 pl-4 shadow-[0_6px_24px_color-mix(in_srgb,var(--foreground)_6%,transparent)]',
          error?.code === 'CONTEXT_TOO_LARGE' ? 'border-danger-border' : 'border-border',
          'focus-within:border-ring',
        )}
      >
        <label className="block">
          <span className="sr-only">Message Codefarm AI</span>
          <textarea
            id={COMPOSER_ID}
            ref={ref}
            rows={large ? 3 : 2}
            value={text}
            placeholder={placeholder}
            onChange={(e) => {
              setDraft(draftKey, e.target.value)
              if (error) setError(draftKey, undefined)
            }}
            onKeyDown={onKeyDown}
            className={cn(
              'block w-full resize-none bg-transparent leading-normal text-foreground outline-none placeholder:text-muted-foreground',
              large ? 'text-base' : 'text-[15px]',
            )}
            data-testid="composer-input"
          />
        </label>
        {error && (
          <p role="alert" className="text-[13px] leading-normal text-danger-foreground" data-testid="send-error">
            {error.message}
          </p>
        )}
        <div className="flex items-center justify-end gap-1.5">
          {busy ? (
            <button
              type="button"
              onClick={onStop}
              aria-label="Stop generating"
              aria-keyshortcuts="Escape"
              className="flex h-11 items-center gap-2 rounded-full bg-foreground px-4 text-[13px] font-medium text-background hover:opacity-90"
            >
              <span aria-hidden className="size-3 rounded-[3px] bg-background" />
              Stop
            </button>
          ) : (
            <button
              type="submit"
              aria-label="Send message"
              disabled={!canSend}
              className="flex size-11 items-center justify-center rounded-full bg-primary text-primary-foreground hover:bg-primary-hover disabled:bg-border disabled:text-surface"
            >
              <ArrowUp className="size-[18px]" aria-hidden />
            </button>
          )}
        </div>
      </form>
      <p className="text-center text-xs text-muted-foreground">Runs locally on Ollama. Answers can be wrong, so check anything important.</p>
    </div>
  )
}
