import { zodResolver } from '@hookform/resolvers/zod'
import { Download } from 'lucide-react'
import { useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { deleteAccount, exportAccount } from '@/api/mutations'
import { Field } from '@/components/Field'
import { Button } from '@/components/ui/button'
import { Dialog, DialogClose, DialogContent } from '@/components/ui/dialog'
import { errorMessage } from '@/lib/errorMessage'
import { deleteAccountSchema } from '@/lib/schemas'
import { toastError } from '@/stores/toast'
import { useEndSession } from '../auth/useSignOut'
import { downloadBlob } from '../conversations/useConversationActions'

function DeleteAccountDialog({ onClose, returnFocus }: { onClose: () => void; returnFocus: () => void }) {
  const endSession = useEndSession()
  const form = useForm({ resolver: zodResolver(deleteAccountSchema), defaultValues: { password: '' } })
  const { errors, isSubmitting } = form.formState
  const submit = form.handleSubmit(async ({ password }) => {
    try {
      await deleteAccount(password)
    } catch (e) {
      form.setError('password', { message: errorMessage(e) }, { shouldFocus: true })
      return
    }
    await endSession()
  })
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        title="Delete your account?"
        description="Every chat, file, project, assistant and memory will be deleted. This can’t be undone."
        onCloseAutoFocus={(e) => (e.preventDefault(), returnFocus())}
      >
        <form onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-4">
          <Field data-autofocus label="Your password" type="password" autoComplete="current-password" error={errors.password?.message} {...form.register('password')} />
          <div className="flex justify-end gap-2">
            <DialogClose asChild>
              <Button variant="outline" className="h-11">
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" variant="destructive" className="h-11" disabled={isSubmitting}>
              {isSubmitting ? 'Deleting…' : 'Delete account'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function DataSection() {
  const [exporting, setExporting] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const deleteButton = useRef<HTMLButtonElement>(null)

  async function download() {
    setExporting(true)
    try {
      const { blob, fileName } = await exportAccount()
      downloadBlob(blob, fileName)
    } catch {
      toastError('Couldn’t export your data. Try again.')
    } finally {
      setExporting(false)
    }
  }

  return (
    <>
      <section className="flex flex-col gap-3">
        <h2 className="text-[17px] font-semibold">Export your data</h2>
        <p className="text-sm leading-normal text-muted-foreground">
          One JSON file with your chats, including every version of each message, and your projects, assistants, memories and settings. Uploaded files are listed, but not included.
        </p>
        <Button variant="outline" className="h-11 self-start" disabled={exporting} onClick={() => void download()}>
          <Download aria-hidden />
          {exporting ? 'Exporting…' : 'Export data'}
        </Button>
      </section>
      <section className="flex flex-col gap-3 border-t border-border-subtle pt-5">
        <h2 className="text-[17px] font-semibold">Delete account</h2>
        <p className="text-sm leading-normal text-muted-foreground">Deletes your account and everything in it from this machine.</p>
        <Button ref={deleteButton} variant="outline" className="h-11 self-start text-danger-foreground" onClick={() => setDeleting(true)}>
          Delete account
        </Button>
      </section>
      {deleting && <DeleteAccountDialog onClose={() => setDeleting(false)} returnFocus={() => deleteButton.current?.focus()} />}
    </>
  )
}
