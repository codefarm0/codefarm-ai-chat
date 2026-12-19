import { AlertTriangle, FileText, FolderInput, LoaderCircle, Trash2, Upload as UploadIcon, X } from 'lucide-react'
import { useEffect, useRef, useState, type DragEvent } from 'react'
import { Link } from 'react-router'
import { ApiError } from '@/api/client'
import { useConversation, useDocuments, useProjects } from '@/api/queries'
import type { Document } from '@/api/types'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { toast, toastError } from '@/stores/toast'
import { ACCEPT, describeDocument, finishedSince, folderFiles, MAX_FOLDER_FILES, summarize } from './describe'
import { useDocumentActions } from './useDocumentActions'

const BADGE = 'shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold'

/** Which chats can use the file, for the page that lists them all. */
function Scope({ doc }: { doc: Document }) {
  const project = useProjects().data?.find((p) => p.id === doc.projectId)
  const chat = useConversation(doc.conversationId ?? undefined).data
  const link = 'w-fit max-w-full truncate text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground'
  if (doc.scope === 'library') return <span className="text-xs text-muted-foreground">Every chat</span>
  if (doc.scope === 'project' && project) {
    return (
      <Link to={`/projects/${project.id}`} className={link}>
        Project: {project.name}
      </Link>
    )
  }
  if (doc.scope === 'chat' && chat) {
    return (
      <Link to={`/c/${chat.id}`} className={link}>
        Chat: {chat.title}
      </Link>
    )
  }
  return null
}

function DocumentRow({ doc, showScope, onRetry, onDelete }: { doc: Document; showScope: boolean; onRetry: () => Promise<void>; onDelete: () => void }) {
  const [retrying, setRetrying] = useState(false)
  const failed = doc.status === 'failed'
  return (
    <li className={cn('flex flex-col gap-2 rounded-[10px] border p-2.5', failed ? 'border-danger-border bg-danger' : 'border-border-subtle')} data-testid="document-row" data-status={doc.status}>
      <div className="flex items-center gap-2.5">
        {failed ? <AlertTriangle className="size-[18px] shrink-0 text-danger-foreground" aria-hidden /> : <FileText className="size-[18px] shrink-0 text-muted-foreground" aria-hidden />}
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="text-[13px] font-medium [overflow-wrap:anywhere]">{doc.fileName}</span>
          <span className={cn('text-xs', failed ? 'text-danger-foreground' : 'text-muted-foreground')}>{describeDocument(doc)}</span>
          {showScope && <Scope doc={doc} />}
        </div>
        {doc.status === 'ready' && <span className={cn(BADGE, 'bg-accent text-accent-foreground')}>Ready</span>}
        {doc.status === 'processing' && <span className={cn(BADGE, 'bg-info text-info-foreground')}>Processing</span>}
        {failed && (
          <Button
            variant="outline"
            size="sm"
            className="h-11 text-danger-foreground sm:h-8"
            aria-label={`Retry ${doc.fileName}`}
            disabled={retrying}
            onClick={() => {
              setRetrying(true)
              void onRetry().finally(() => setRetrying(false))
            }}
          >
            Retry
          </Button>
        )}
        <button
          type="button"
          aria-label={`Delete ${doc.fileName}`}
          onClick={onDelete}
          className="-mr-1 flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground sm:size-8"
        >
          <Trash2 className="size-4" aria-hidden />
        </button>
      </div>
      {doc.status === 'processing' && (
        <div
          role="progressbar"
          aria-label={`${doc.fileName} progress`}
          aria-valuenow={doc.progress?.percent ?? 0}
          aria-valuemin={0}
          aria-valuemax={100}
          className="h-1.5 overflow-hidden rounded-full bg-border-subtle"
        >
          <div className="h-full rounded-full bg-info-strong transition-[width] duration-700" style={{ width: `${doc.progress?.percent ?? 0}%` }} />
        </div>
      )}
    </li>
  )
}

/** Upload, live processing status, retry and delete. For one project, or for every file. */
export function FilesPanel({ projectId }: { projectId?: string }) {
  const documents = useDocuments(projectId)
  const { uploads, upload, dismiss, retry, remove } = useDocumentActions(projectId)
  const input = useRef<HTMLInputElement>(null)
  const folder = useRef<HTMLInputElement>(null)
  const drop = useRef<HTMLButtonElement>(null)
  const [over, setOver] = useState(false)
  const [deleting, setDeleting] = useState<Document | null>(null)

  const list = documents.data
  const previous = useRef<Document[]>([])
  const [announcement, setAnnouncement] = useState('')
  useEffect(() => {
    if (!list) return
    const finished = finishedSince(previous.current, list)
    if (finished.length > 0) setAnnouncement(finished.join(' '))
    previous.current = list
  }, [list])

  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setOver(false)
    void upload([...e.dataTransfer.files])
  }

  return (
    <section aria-labelledby="files-title" className="flex flex-col gap-3 rounded-2xl border border-border-subtle p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 id="files-title" className="text-[15px] font-semibold">
          Files
        </h2>
        {list && <span className="text-xs text-muted-foreground">{summarize(list)}</span>}
      </div>

      <input
        ref={input}
        type="file"
        multiple
        accept={ACCEPT}
        className="hidden"
        data-testid="file-input"
        onChange={(e) => {
          const files = [...(e.target.files ?? [])]
          // Clear it, so choosing the same file again still counts as a change.
          e.target.value = ''
          if (files.length > 0) void upload(files)
        }}
      />
      <input
        ref={folder}
        type="file"
        multiple
        // Not in React's types yet. Every current browser supports it.
        {...{ webkitdirectory: '' }}
        className="hidden"
        data-testid="folder-input"
        onChange={(e) => {
          const { picked, skipped } = folderFiles([...(e.target.files ?? [])])
          e.target.value = ''
          if (picked.length === 0) {
            toastError('This folder has no Markdown files.')
            return
          }
          if (skipped > 0) {
            const more = picked.length === MAX_FOLDER_FILES ? ` Up to ${MAX_FOLDER_FILES} are imported at once.` : ''
            toast(`Importing ${picked.length} Markdown ${picked.length === 1 ? 'file' : 'files'}. ${skipped} other ${skipped === 1 ? 'file was' : 'files were'} left out.${more}`)
          }
          void upload(picked)
        }}
      />
      <button
        ref={drop}
        type="button"
        onClick={() => input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
        className={cn('flex flex-col items-center gap-1.5 rounded-xl border-[1.5px] border-dashed p-4', over ? 'border-primary bg-accent' : 'border-layer-empty bg-background hover:bg-muted')}
        data-testid="dropzone"
      >
        <UploadIcon className="size-[22px] text-primary" aria-hidden />
        <span className="text-sm font-semibold">Drop files or browse</span>
        <span className="text-xs text-muted-foreground">PDF, Markdown or text, up to 25 MB</span>
      </button>
      <Button variant="outline" className="h-11 self-start sm:h-9" onClick={() => folder.current?.click()}>
        <FolderInput className="size-4" aria-hidden />
        Import a folder of Markdown
      </Button>

      <p className="sr-only" aria-live="polite" data-testid="files-announcer">
        {announcement}
      </p>

      {uploads.length > 0 && (
        <ul className="flex flex-col gap-2" aria-label="Uploads">
          {uploads.map((u) => (
            <li key={u.id} className={cn('flex min-h-12 items-center gap-2.5 rounded-[10px] border p-2.5', u.error ? 'border-danger-border bg-danger' : 'border-border-subtle')}>
              {u.error ? <AlertTriangle className="size-[18px] shrink-0 text-danger-foreground" aria-hidden /> : <LoaderCircle className="size-[18px] shrink-0 animate-spin text-primary" aria-hidden />}
              <div className="flex min-w-0 flex-1 flex-col" role={u.error ? 'alert' : undefined}>
                <span className="text-[13px] font-medium [overflow-wrap:anywhere]">{u.fileName}</span>
                <span className={cn('text-xs', u.error ? 'text-danger-foreground' : 'text-muted-foreground')}>{u.error ?? 'Uploading…'}</span>
              </div>
              {u.error && (
                <button type="button" aria-label={`Dismiss ${u.fileName}`} onClick={() => dismiss(u.id)} className="flex size-11 shrink-0 items-center justify-center rounded-lg text-danger-foreground sm:size-8">
                  <X className="size-4" aria-hidden />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {documents.isLoading && <p className="text-sm text-muted-foreground">Loading files…</p>}
      {documents.isError && (
        <p role="alert" className="text-sm text-danger-foreground">
          Couldn’t load the files.
        </p>
      )}
      {list?.length === 0 && uploads.length === 0 && <p className="text-[13px] text-muted-foreground">No files yet. Answers can quote the files you add here.</p>}
      {list && list.length > 0 && (
        <ul className="flex flex-col gap-2" aria-label="Files">
          {list.map((d) => (
            <DocumentRow
              key={d.id}
              doc={d}
              showScope={!projectId}
              onRetry={() => retry(d.id).catch((e: unknown) => toastError(e instanceof ApiError ? e.message : 'Couldn’t retry this file.'))}
              onDelete={() => setDeleting(d)}
            />
          ))}
        </ul>
      )}

      {deleting && (
        <ConfirmDialog
          title="Delete file?"
          description={
            <>
              <strong className="font-semibold text-foreground">{deleting.fileName}</strong> and its search index will be deleted. Answers that quoted it keep their quotes.
            </>
          }
          confirmLabel="Delete"
          busyLabel="Deleting…"
          failure="Couldn’t delete this file. Try again."
          onConfirm={async () => {
            await remove(deleting.id)
            toast('File deleted')
          }}
          onClose={() => setDeleting(null)}
          returnFocus={() => drop.current?.focus()}
        />
      )}
    </section>
  )
}
