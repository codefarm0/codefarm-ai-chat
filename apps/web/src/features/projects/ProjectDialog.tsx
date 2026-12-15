import { useState, type FormEvent } from 'react'
import { ApiError } from '@/api/client'
import type { Project } from '@/api/types'
import { Button } from '@/components/ui/button'
import { Dialog, DialogClose, DialogContent } from '@/components/ui/dialog'
import { useProjectActions } from './useProjectActions'

const field = 'rounded-[var(--radius-control)] border border-input bg-surface px-3 text-[15px] font-normal outline-none focus:border-ring'

/** Creates a project, or edits one. `focus` picks the field that starts with the cursor. */
export function ProjectDialog({
  project,
  focus = 'name',
  onClose,
  returnFocus,
}: {
  project?: Project
  focus?: 'name' | 'instructions'
  onClose: () => void
  returnFocus: () => void
}) {
  const { create, update } = useProjectActions()
  const [name, setName] = useState(project?.name ?? '')
  const [instructions, setInstructions] = useState(project?.instructions ?? '')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return setError('A project needs a name.')
    setSaving(true)
    try {
      const body = { name: name.trim(), instructions: instructions.trim() }
      if (project) await update(project.id, body)
      else await create(body)
      onClose()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Couldn’t save the project. Try again.')
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        title={project ? 'Edit project' : 'New project'}
        description="Chats in a project can search its files and follow its instructions."
        onCloseAutoFocus={(e) => (e.preventDefault(), returnFocus())}
      >
        <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-4" noValidate>
          <label className="flex flex-col gap-1.5 text-[13px] font-medium">
            Name
            <input
              data-autofocus={focus === 'name' || undefined}
              value={name}
              maxLength={80}
              aria-invalid={!!error}
              onChange={(e) => {
                setName(e.target.value)
                setError(null)
              }}
              className={`h-11 ${field}`}
            />
          </label>
          <label className="flex flex-col gap-1.5 text-[13px] font-medium">
            Instructions (optional)
            <textarea
              data-autofocus={focus === 'instructions' || undefined}
              value={instructions}
              rows={5}
              maxLength={4000}
              placeholder="For example: prefer Spring AI 2.x and show Java examples with records."
              onChange={(e) => setInstructions(e.target.value)}
              className={`py-2.5 leading-normal ${field}`}
            />
          </label>
          {error && (
            <p role="alert" className="text-[13px] text-danger-foreground">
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
              {saving ? 'Saving…' : project ? 'Save' : 'Create project'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
