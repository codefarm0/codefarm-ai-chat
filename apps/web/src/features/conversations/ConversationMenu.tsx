import { Archive, ArchiveRestore, FileDown, FileJson, MoreHorizontal, Pencil, Trash2 } from 'lucide-react'
import { useRef, useState, type FormEvent } from 'react'
import { ApiError } from '@/api/client'
import type { Conversation } from '@/api/types'
import { Button } from '@/components/ui/button'
import { Dialog, DialogClose, DialogContent } from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { toast, toastError } from '@/stores/toast'
import { COMPOSER_ID } from '../shortcuts/store'
import { useConversationActions } from './useConversationActions'

const MAX_TITLE = 200

const errorText = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback)

interface DialogProps {
  conversation: Conversation
  open: boolean
  onOpenChange: (o: boolean) => void
  /** Puts focus back on the menu button that opened the dialog. */
  returnFocus: () => void
}

function RenameDialog({ conversation, open, onOpenChange, returnFocus }: DialogProps) {
  const { rename } = useConversationActions()
  const [title, setTitle] = useState(conversation.title)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    const value = title.trim()
    if (!value) return setError('A chat needs a name.')
    if (value === conversation.title) return onOpenChange(false)
    setSaving(true)
    try {
      await rename(conversation.id, value)
      onOpenChange(false)
    } catch (err) {
      setError(errorText(err, 'Couldn’t rename this chat. Try again.'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Rename chat" onCloseAutoFocus={(e) => (e.preventDefault(), returnFocus())}>
        <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-4" noValidate>
          <label className="flex flex-col gap-1.5 text-[13px] font-medium">
            Name
            <input
              data-autofocus
              value={title}
              maxLength={MAX_TITLE}
              onChange={(e) => {
                setTitle(e.target.value)
                setError(null)
              }}
              onFocus={(e) => e.currentTarget.select()}
              aria-invalid={!!error}
              aria-describedby={error ? 'rename-error' : undefined}
              className="h-11 rounded-[var(--radius-control)] border border-input bg-surface px-3 text-[15px] font-normal outline-none focus:border-ring"
            />
          </label>
          {error && (
            <p id="rename-error" role="alert" className="text-[13px] text-danger-foreground">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <DialogClose asChild>
              <Button variant="outline" className="h-11">
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" className="h-11" disabled={saving}>
              {saving ? 'Saving…' : 'Save'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function DeleteDialog({ conversation, open, onOpenChange, returnFocus }: DialogProps) {
  const { remove } = useConversationActions()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function confirm() {
    setBusy(true)
    setError(null)
    try {
      await remove(conversation.id)
      onOpenChange(false)
      toast('Chat deleted')
    } catch (err) {
      setError(errorText(err, 'Couldn’t delete this chat. Try again.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        onCloseAutoFocus={(e) => (e.preventDefault(), returnFocus())}
        title="Delete chat?"
        description={
          <>
            <strong className="font-semibold text-foreground">{conversation.title}</strong> and every version of its messages will be
            deleted. This can’t be undone.
          </>
        }
      >
        {error && (
          <p role="alert" className="text-[13px] text-danger-foreground">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <DialogClose asChild>
            <Button variant="outline" className="h-11" data-autofocus>
              Cancel
            </Button>
          </DialogClose>
          <Button variant="destructive" className="h-11" disabled={busy} onClick={() => void confirm()}>
            {busy ? 'Deleting…' : 'Delete'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

/**
 * The "more" menu for one conversation. Dialogs are rendered beside the menu, not inside it,
 * so closing the menu doesn't unmount them.
 */
export function ConversationMenu({
  conversation,
  className,
  label = `Actions for ${conversation.title}`,
  align = 'end',
}: {
  conversation: Conversation
  className?: string
  label?: string
  align?: 'start' | 'end'
}) {
  const { archive, restore, exportAs } = useConversationActions()
  const [dialog, setDialog] = useState<'rename' | 'delete' | null>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  /** Set while a menu item opens a dialog, so the menu doesn't pull focus back to its button. */
  const opening = useRef(false)
  const archived = conversation.status === 'archived'
  const openDialog = (which: 'rename' | 'delete') => {
    opening.current = true
    setDialog(which)
  }
  const returnFocus = () => {
    // After a delete the row is gone: fall back to the message box.
    if (trigger.current?.isConnected) trigger.current.focus()
    else document.getElementById(COMPOSER_ID)?.focus()
  }

  const run = (action: () => Promise<unknown>, failure: string) => () =>
    void action().catch((e: unknown) => toastError(errorText(e, failure)))

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          ref={trigger}
          aria-label={label}
          className={cn(
            'flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground data-[state=open]:bg-muted',
            className,
          )}
        >
          <MoreHorizontal className="size-[18px]" aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align={align}
          onCloseAutoFocus={(e) => {
            if (opening.current) e.preventDefault()
            opening.current = false
          }}
        >
          <DropdownMenuItem onSelect={() => openDialog('rename')}>
            <Pencil aria-hidden />
            Rename
          </DropdownMenuItem>
          {archived ? (
            <DropdownMenuItem
              onSelect={run(async () => {
                await restore(conversation.id)
                toast('Chat restored')
              }, 'Couldn’t restore this chat.')}
            >
              <ArchiveRestore aria-hidden />
              Restore from archive
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem
              onSelect={run(async () => {
                await archive(conversation.id)
                toast('Chat archived', { label: 'Undo', run: run(() => restore(conversation.id), 'Couldn’t restore this chat.') })
              }, 'Couldn’t archive this chat.')}
            >
              <Archive aria-hidden />
              Archive
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={run(() => exportAs(conversation.id, 'markdown'), 'Couldn’t export this chat.')}>
            <FileDown aria-hidden />
            Export as Markdown
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={run(() => exportAs(conversation.id, 'json'), 'Couldn’t export this chat.')}>
            <FileJson aria-hidden />
            Export as JSON
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="danger" onSelect={() => openDialog('delete')}>
            <Trash2 aria-hidden />
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {/* Mounted only while open, so each opening starts from the current title. */}
      {dialog === 'rename' && <RenameDialog conversation={conversation} open onOpenChange={(o) => setDialog(o ? 'rename' : null)} returnFocus={returnFocus} />}
      {dialog === 'delete' && <DeleteDialog conversation={conversation} open onOpenChange={(o) => setDialog(o ? 'delete' : null)} returnFocus={returnFocus} />}
    </>
  )
}
