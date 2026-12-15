import { zodResolver } from '@hookform/resolvers/zod'
import { useQueryClient } from '@tanstack/react-query'
import { Pause, Pencil, Play, Plus, Search, Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link } from 'react-router'
import { createMemory, deleteAllMemories, deleteMemory, updateMemory } from '@/api/mutations'
import { queryKeys, useMemories } from '@/api/queries'
import type { Memory } from '@/api/types'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { controlClass, FormError, TextArea } from '@/components/Field'
import { Button } from '@/components/ui/button'
import { Dialog, DialogClose, DialogContent } from '@/components/ui/dialog'
import { Switch } from '@/components/ui/switch'
import { errorMessage } from '@/lib/errorMessage'
import { memorySchema } from '@/lib/schemas'
import { cn } from '@/lib/utils'
import { toast, toastError } from '@/stores/toast'
import { relativeDay } from '../projects/relativeDay'
import { useUpdateSettings } from './useUpdateSettings'

const iconButton = 'flex size-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground sm:size-9'

function MemoryDialog({ memory, onSaved, onClose, returnFocus }: { memory?: Memory; onSaved: () => Promise<void>; onClose: () => void; returnFocus: () => void }) {
  const form = useForm({ resolver: zodResolver(memorySchema), defaultValues: { content: memory?.content ?? '' } })
  const { errors, isSubmitting } = form.formState

  const save = form.handleSubmit(async (values) => {
    try {
      if (memory) await updateMemory(memory.id, values)
      else await createMemory(values)
      await onSaved()
      toast(memory ? 'Memory updated' : 'Memory added')
      onClose()
    } catch (e) {
      form.setError('root', { message: errorMessage(e) })
    }
  })

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent title={memory ? 'Edit memory' : 'Add memory'} onCloseAutoFocus={(e) => (e.preventDefault(), returnFocus())}>
        <form onSubmit={(e) => void save(e)} noValidate className="flex flex-col gap-4">
          <TextArea
            data-autofocus
            label="What should Codefarm AI remember?"
            rows={3}
            hint="Don’t save passwords or other secrets."
            error={errors.content?.message}
            {...form.register('content')}
          />
          <FormError message={errors.root?.message} />
          <div className="flex justify-end gap-2">
            <DialogClose asChild>
              <Button variant="outline" className="h-11">
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" className="h-11" disabled={isSubmitting}>
              {isSubmitting ? 'Saving…' : 'Save'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function Origin({ memory: m }: { memory: Memory }) {
  if (m.source) {
    return (
      <>
        From{' '}
        <Link to={`/c/${m.source.conversationId}`} className="underline underline-offset-2 hover:text-foreground">
          “{m.source.title}”
        </Link>
      </>
    )
  }
  return m.origin === 'explicit' ? 'You added this' : 'From a deleted chat'
}

type OpenDialog = { kind: 'add' } | { kind: 'edit' | 'delete'; memory: Memory } | { kind: 'deleteAll' }

export function MemorySection({ enabled }: { enabled: boolean }) {
  const queryClient = useQueryClient()
  const memories = useMemories()
  const updateSettings = useUpdateSettings()
  const [query, setQuery] = useState('')
  const [dialog, setDialog] = useState<OpenDialog | null>(null)
  const add = useRef<HTMLButtonElement>(null)
  /** The row button that opened the dialog. After a delete it is gone, so focus goes to Add. */
  const opener = useRef<HTMLElement | null>(null)

  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.memories })
  const run = async (action: () => Promise<unknown>, done: string) => {
    try {
      await action()
      await refresh()
      toast(done)
    } catch (e) {
      toastError(errorMessage(e))
    }
  }
  const open = (next: OpenDialog) => {
    opener.current = document.activeElement as HTMLElement | null
    setDialog(next)
  }
  const returnFocus = () => (opener.current?.isConnected ? opener.current : add.current)?.focus()

  const all = memories.data ?? []
  const suggestions = all.filter((m) => m.status === 'candidate')
  const saved = all.filter((m) => m.status !== 'candidate')
  const wanted = query.trim().toLowerCase()
  const shown = saved.filter((m) => m.content.toLowerCase().includes(wanted))

  return (
    <section aria-labelledby="memory-title" className="flex flex-col gap-3.5 border-t border-border-subtle pt-5">
      <div className="flex items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h2 id="memory-title" className="text-[17px] font-semibold">
            Memory
          </h2>
          <p className="text-sm leading-normal text-muted-foreground">Codefarm AI uses only memories that are relevant to the current chat. Temporary chats never create memories.</p>
        </div>
        <Switch
          checked={enabled}
          aria-labelledby="memory-title"
          onCheckedChange={(memoryEnabled) => void updateSettings({ memoryEnabled }).catch((e: unknown) => toastError(errorMessage(e)))}
        />
      </div>

      {!enabled && (
        <p role="status" className="rounded-[var(--radius-card)] border border-warning-border bg-warning px-3.5 py-2.5 text-sm text-warning-foreground" data-testid="memory-off">
          Memory is off. Nothing below is used in answers, and chats don’t save or suggest anything new.
        </p>
      )}

      {suggestions.length > 0 && (
        <div className="flex flex-col gap-2.5 rounded-[var(--radius-card)] border border-border bg-background p-3.5" data-testid="memory-suggestions">
          <h3 className="text-sm font-semibold text-accent-foreground">Suggested from recent chats</h3>
          <ul className="flex flex-col gap-2.5">
            {suggestions.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center gap-2.5">
                <span className="min-w-0 flex-[1_1_260px] text-sm [overflow-wrap:anywhere]">{m.content}</span>
                <span className="text-xs text-muted-foreground">
                  <Origin memory={m} />
                </span>
                <span className="flex gap-2">
                  <Button size="sm" className="h-11 sm:h-9" aria-label={`Save: ${m.content}`} onClick={() => void run(() => updateMemory(m.id, { status: 'active' }), 'Memory saved').then(() => add.current?.focus())}>
                    Save
                  </Button>
                  <Button variant="outline" size="sm" className="h-11 sm:h-9" aria-label={`Dismiss: ${m.content}`} onClick={() => void run(() => deleteMemory(m.id), 'Suggestion dismissed').then(() => add.current?.focus())}>
                    Dismiss
                  </Button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2.5">
        <label className="relative flex-[1_1_240px]">
          <span className="sr-only">Search memories</span>
          <Search className="pointer-events-none absolute top-3.5 left-3 size-4 text-muted-foreground" aria-hidden />
          <input type="search" value={query} placeholder="Search memories" onChange={(e) => setQuery(e.target.value)} className={cn(controlClass, 'h-11 w-full pl-9 text-sm')} />
        </label>
        <Button ref={add} variant="outline" className="h-11" onClick={() => open({ kind: 'add' })}>
          <Plus aria-hidden />
          Add memory
        </Button>
      </div>

      {memories.isLoading && <p className="text-sm text-muted-foreground">Loading memories…</p>}
      {memories.isError && <FormError message="Couldn’t load your memories." />}
      {memories.data && shown.length === 0 && <p className="text-sm text-muted-foreground">{wanted ? `No memories match “${query.trim()}”.` : 'No memories yet. Add one, or say “remember that…” in a chat.'}</p>}
      {shown.length > 0 && (
        <ul aria-label="Memories" className="overflow-hidden rounded-[var(--radius-card)] border border-border-subtle">
          {shown.map((m) => {
            const paused = m.status === 'disabled'
            return (
              <li key={m.id} data-testid="memory" data-status={m.status} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border-subtle py-2.5 pr-2 pl-3.5 last:border-b-0">
                <span className={cn('flex min-w-0 flex-[1_1_260px] flex-col gap-0.5', paused && 'text-muted-foreground')}>
                  <span className="text-sm [overflow-wrap:anywhere]">{m.content}</span>
                  <span className="text-xs text-muted-foreground">
                    <Origin memory={m} /> · {relativeDay(m.createdAt)}
                  </span>
                </span>
                <span className={cn('rounded-md px-2 py-0.5 text-xs font-semibold', paused ? 'bg-muted text-muted-foreground' : 'bg-accent text-accent-foreground')}>{paused ? 'Paused' : 'Active'}</span>
                <span className="flex">
                  <button
                    type="button"
                    className={iconButton}
                    aria-label={`${paused ? 'Resume' : 'Pause'}: ${m.content}`}
                    onClick={() => void run(() => updateMemory(m.id, { status: paused ? 'active' : 'disabled' }), paused ? 'Memory resumed' : 'Memory paused')}
                  >
                    {paused ? <Play className="size-4" aria-hidden /> : <Pause className="size-4" aria-hidden />}
                  </button>
                  <button type="button" className={iconButton} aria-label={`Edit: ${m.content}`} onClick={() => open({ kind: 'edit', memory: m })}>
                    <Pencil className="size-4" aria-hidden />
                  </button>
                  <button type="button" className={iconButton} aria-label={`Delete: ${m.content}`} onClick={() => open({ kind: 'delete', memory: m })}>
                    <Trash2 className="size-4" aria-hidden />
                  </button>
                </span>
              </li>
            )
          })}
        </ul>
      )}
      {all.length > 0 && (
        <Button variant="danger" className="h-11 self-start" onClick={() => open({ kind: 'deleteAll' })}>
          Delete all memories
        </Button>
      )}

      {(dialog?.kind === 'add' || dialog?.kind === 'edit') && (
        <MemoryDialog memory={dialog.kind === 'edit' ? dialog.memory : undefined} onSaved={refresh} onClose={() => setDialog(null)} returnFocus={returnFocus} />
      )}
      {(dialog?.kind === 'delete' || dialog?.kind === 'deleteAll') && (
        <ConfirmDialog
          title={dialog.kind === 'delete' ? 'Delete memory?' : 'Delete all memories?'}
          description={dialog.kind === 'delete' ? `“${dialog.memory.content}” will be deleted. This can’t be undone.` : 'Every memory and suggestion will be deleted. This can’t be undone.'}
          confirmLabel={dialog.kind === 'delete' ? 'Delete' : 'Delete all'}
          busyLabel="Deleting…"
          failure="Couldn’t delete. Try again."
          onConfirm={async () => {
            await (dialog.kind === 'delete' ? deleteMemory(dialog.memory.id) : deleteAllMemories())
            await refresh()
            toast(dialog.kind === 'delete' ? 'Memory deleted' : 'All memories deleted')
          }}
          onClose={() => setDialog(null)}
          returnFocus={returnFocus}
        />
      )}
    </section>
  )
}
