import { Pencil } from 'lucide-react'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import type { AttachmentPart, Message } from '@/api/types'
import { Button } from '@/components/ui/button'
import { SentAttachments } from './Attachments'
import { toSendError, useChatActions } from './useChatActions'
import { VersionSwitcher } from './VersionSwitcher'

export const messageText = (m: Message) => m.content.map((p) => (p.type === 'text' ? p.text : '')).join('')
export const messageAttachments = (m: Message) => m.content.filter((p): p is AttachmentPart => p.type === 'attachment')

function EditBox({ initial, onCancel, onSave }: { initial: string; onCancel: () => void; onSave: (text: string) => Promise<void> }) {
  const [text, setText] = useState(initial)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const ref = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.focus()
    el.setSelectionRange(el.value.length, el.value.length)
  }, [])

  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`
  }, [text])

  const changed = text.trim().length > 0 && text.trim() !== initial.trim()

  async function save() {
    if (!changed || saving) return
    setSaving(true)
    setError(null)
    try {
      await onSave(text.trim())
    } catch (e) {
      setError(toSendError(e).message)
      setSaving(false)
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Escape') {
      // Cancel the edit, and keep Escape from also reaching the global Stop shortcut.
      e.preventDefault()
      e.stopPropagation()
      onCancel()
    } else if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      void save()
    }
  }

  return (
    <div className="flex w-full max-w-[min(100%,600px)] flex-col gap-2 rounded-[18px] border border-border bg-surface p-3 focus-within:border-ring">
      <label className="block">
        <span className="sr-only">Edit your message</span>
        <textarea
          ref={ref}
          value={text}
          rows={2}
          onChange={(e) => {
            setText(e.target.value)
            setError(null)
          }}
          onKeyDown={onKeyDown}
          className="block w-full resize-none bg-transparent text-[15px] leading-relaxed outline-none"
          data-testid="edit-input"
        />
      </label>
      {error && (
        <p role="alert" className="text-[13px] text-danger-foreground">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <span className="mr-auto text-xs text-muted-foreground">Sends as a new version. The original stays.</span>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" className="h-11 sm:h-9" onClick={onCancel}>
            Cancel
          </Button>
          <Button size="sm" className="h-11 sm:h-9" disabled={!changed || saving} onClick={() => void save()}>
            {saving ? 'Sending…' : 'Send'}
          </Button>
        </div>
      </div>
    </div>
  )
}

export function UserMessage({
  text,
  attachments = [],
  sending = false,
  message,
  conversationId,
  locked = false,
}: {
  text: string
  attachments?: Array<{ fileName: string; sizeBytes: number }>
  sending?: boolean
  /** Absent for the optimistic copy shown while sending. */
  message?: Message
  conversationId?: string
  /** An answer is being generated, so versions can't change. */
  locked?: boolean
}) {
  const { edit } = useChatActions()
  const [editing, setEditing] = useState(false)
  const editButton = useRef<HTMLButtonElement>(null)

  const stopEditing = () => {
    setEditing(false)
    requestAnimationFrame(() => editButton.current?.focus())
  }

  return (
    <div className="flex flex-col items-end gap-1" data-testid="user-message">
      <SentAttachments files={attachments} />
      {editing && message && conversationId ? (
        <EditBox
          initial={text}
          onCancel={stopEditing}
          onSave={async (next) => {
            await edit(conversationId, message.id, next)
            setEditing(false)
          }}
        />
      ) : (
        <div className="max-w-[85%] rounded-[18px] bg-muted px-4 py-3 text-[15px] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere] sm:max-w-[80%]" data-testid="user-text">
          {text}
        </div>
      )}
      {sending && <span className="text-xs text-muted-foreground">Sending…</span>}
      {message && conversationId && !editing && (
        <div className="flex items-center gap-0.5">
          <button
            ref={editButton}
            type="button"
            aria-label="Edit message"
            disabled={locked}
            onClick={() => setEditing(true)}
            className="flex size-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-40 sm:size-8"
          >
            <Pencil className="size-[15px]" aria-hidden />
          </button>
          <VersionSwitcher conversationId={conversationId} message={message} kind="message" disabled={locked} />
        </div>
      )}
    </div>
  )
}
