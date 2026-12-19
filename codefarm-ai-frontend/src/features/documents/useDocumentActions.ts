import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useState } from 'react'
import { ApiError } from '@/api/client'
import { deleteDocument, reprocessDocument, uploadDocument } from '@/api/mutations'
import { queryKeys } from '@/api/queries'
import type { Document } from '@/api/types'
import { checkFile, type FolderFile } from './describe'

/** A folder can hold hundreds of files. This many upload at a time. */
const PARALLEL_UPLOADS = 4

export interface Upload {
  id: string
  fileName: string
  /** Set when the file was refused, by the checks here or by the server. */
  error: string | null
}

export function useDocumentActions(projectId?: string) {
  const queryClient = useQueryClient()
  /** Files not on the server yet, or refused by it. Accepted files appear in the document list. */
  const [uploads, setUploads] = useState<Upload[]>([])

  const refresh = useCallback(() => queryClient.invalidateQueries({ queryKey: queryKeys.allDocuments }), [queryClient])
  const dismiss = useCallback((id: string) => setUploads((list) => list.filter((u) => u.id !== id)), [])

  /** Plain files, or files from a folder with their paths in it. */
  const upload = useCallback(
    async (files: (File | FolderFile)[]) => {
      const batch = files.map((f) => {
        const { file, path } = f instanceof File ? { file: f, path: undefined } : f
        return { file, path, id: crypto.randomUUID(), error: checkFile(file) }
      })
      setUploads((list) => [...batch.map(({ file, path, id, error }) => ({ id, fileName: path ?? file.name, error })), ...list.filter((u) => !u.error)])
      const queue = batch.filter((b) => !b.error)
      const next = async (): Promise<void> => {
        const item = queue.shift()
        if (!item) return
        try {
          await uploadDocument(item.file, { projectId, path: item.path })
          await refresh()
          dismiss(item.id)
        } catch (e) {
          const error = e instanceof ApiError ? e.message : 'Couldn’t upload. Check your connection and try again.'
          setUploads((list) => list.map((u) => (u.id === item.id ? { ...u, error } : u)))
        }
        return next()
      }
      await Promise.all(Array.from({ length: PARALLEL_UPLOADS }, next))
    },
    [dismiss, projectId, refresh],
  )

  const retry = useCallback(
    async (id: string) => {
      const updated = await reprocessDocument(id)
      // Show the new status at once. That also restarts polling.
      queryClient.setQueriesData<Document[]>({ queryKey: queryKeys.allDocuments }, (list) => list?.map((d) => (d.id === id ? updated : d)))
    },
    [queryClient],
  )

  const remove = useCallback(
    async (id: string) => {
      await deleteDocument(id)
      queryClient.removeQueries({ queryKey: queryKeys.document(id) })
      await refresh()
    },
    [queryClient, refresh],
  )

  return { uploads, upload, dismiss, retry, remove }
}
