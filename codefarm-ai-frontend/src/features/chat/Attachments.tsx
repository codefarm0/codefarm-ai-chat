import { AlertTriangle, FileText, LoaderCircle, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { cn } from '@/lib/utils'
import { formatBytes } from '../documents/describe'
import type { AttachmentView } from './useAttachments'

/** Files on their way to the next message, above the text. */
export function AttachmentTray({ items, onRemove, onRetry }: { items: AttachmentView[]; onRemove: (id: string) => void; onRetry: (id: string) => void }) {
  if (items.length === 0) return null
  const failed = items.some((a) => a.state === 'failed')
  const working = items.some((a) => a.state === 'working')
  return (
    <div className="flex flex-col gap-1.5">
      <ul className="flex max-h-56 flex-wrap gap-2 overflow-y-auto" aria-label="Attached files">
        {items.map((a) => (
          <li
            key={a.id}
            data-testid="attachment"
            data-state={a.state}
            className={cn('flex max-w-full items-center gap-2 rounded-[10px] border py-1 pl-2.5', a.state === 'failed' ? 'border-danger-border bg-danger' : 'border-border-subtle bg-background')}
          >
            {a.state === 'working' ? (
              <LoaderCircle className="size-4 shrink-0 animate-spin text-primary" aria-hidden />
            ) : a.state === 'failed' ? (
              <AlertTriangle className="size-4 shrink-0 text-danger-foreground" aria-hidden />
            ) : (
              <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            )}
            <span className="flex min-w-0 flex-col">
              <span className="max-w-56 truncate text-[13px] font-medium" title={a.fileName}>
                {a.fileName}
              </span>
              <span className={cn('text-xs', a.state === 'failed' ? 'text-danger-foreground' : 'text-muted-foreground')}>{a.detail}</span>
            </span>
            {a.canRetry && (
              <button type="button" aria-label={`Retry ${a.fileName}`} onClick={() => onRetry(a.id)} className="h-11 rounded-lg px-2 text-[13px] font-medium text-danger-foreground underline underline-offset-2 sm:h-8">
                Retry
              </button>
            )}
            <button type="button" aria-label={`Remove ${a.fileName}`} onClick={() => onRemove(a.id)} className="flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground sm:size-8">
              <X className="size-4" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
      <p role="status" className={cn('text-xs text-muted-foreground', !failed && !working && 'sr-only')} data-testid="attachment-status">
        {failed ? 'Remove or retry the files that failed, then send.' : working ? 'You can send once your files are ready.' : 'Files ready to send.'}
      </p>
    </div>
  )
}

/** Files sent with a message. The names are stored with it, so they outlive the files. */
export function SentAttachments({ files }: { files: Array<{ fileName: string; sizeBytes: number }> }) {
  if (files.length === 0) return null
  return (
    <ul className="flex max-w-[85%] flex-wrap justify-end gap-2 sm:max-w-[80%]" aria-label="Attached files">
      {files.map((f, i) => (
        <li key={i} className="flex max-w-full items-center gap-2 rounded-[10px] border border-border-subtle px-3 py-2 text-[13px]" data-testid="sent-attachment">
          <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <span className="max-w-56 truncate font-medium" title={f.fileName}>
            {f.fileName}
          </span>
          <span className="shrink-0 text-xs text-muted-foreground">{formatBytes(f.sizeBytes)}</span>
        </li>
      ))}
    </ul>
  )
}

/**
 * Dropping a file anywhere on a chat attaches it. Listens on the window, because a drop that
 * misses the message box would make the browser leave the app and open the file.
 */
export function useFileDrop(onFiles: (files: File[]) => void, enabled: boolean): boolean {
  const [over, setOver] = useState(false)
  useEffect(() => {
    const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files')
    const onDragOver = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      setOver(enabled)
    }
    const onDragLeave = (e: DragEvent) => {
      // relatedTarget is null only when the pointer leaves the window.
      if (!e.relatedTarget) setOver(false)
    }
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      setOver(false)
      if (enabled) onFiles([...(e.dataTransfer?.files ?? [])])
    }
    window.addEventListener('dragover', onDragOver)
    window.addEventListener('dragleave', onDragLeave)
    window.addEventListener('drop', onDrop)
    return () => {
      window.removeEventListener('dragover', onDragOver)
      window.removeEventListener('dragleave', onDragLeave)
      window.removeEventListener('drop', onDrop)
    }
  }, [enabled, onFiles])
  return over
}
