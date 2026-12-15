import { useState, type ReactNode } from 'react'
import { ApiError } from '@/api/client'
import { Button } from './ui/button'
import { Dialog, DialogClose, DialogContent } from './ui/dialog'

/** Asks before something that can't be undone. Cancel has the focus. Mount it to open it. */
export function ConfirmDialog({
  title,
  description,
  confirmLabel,
  busyLabel,
  failure,
  onConfirm,
  onClose,
  returnFocus,
}: {
  title: string
  description: ReactNode
  confirmLabel: string
  busyLabel: string
  /** Shown when the action fails without a message from the server. */
  failure: string
  onConfirm: () => Promise<void>
  onClose: () => void
  returnFocus: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function confirm() {
    setBusy(true)
    setError(null)
    try {
      await onConfirm()
      onClose()
    } catch (e) {
      setError(e instanceof ApiError ? e.message : failure)
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent title={title} description={description} onCloseAutoFocus={(e) => (e.preventDefault(), returnFocus())}>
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
            {busy ? busyLabel : confirmLabel}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
