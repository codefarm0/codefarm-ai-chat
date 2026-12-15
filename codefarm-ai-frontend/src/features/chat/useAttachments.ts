/**
 * Files waiting to be sent with the next message. Each is uploaded as soon as it is chosen,
 * and Send waits until all of them are ready. The list lives in the composer store, so it
 * survives switching chats and can be put back when a send fails.
 */
import { useQueries, useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'
import { ApiError } from '@/api/client'
import { deleteDocument, reprocessDocument, uploadDocument } from '@/api/mutations'
import { documentQuery, queryKeys } from '@/api/queries'
import { useComposerStore, type DraftAttachment } from '@/stores/composer'
import { toastError } from '@/stores/toast'
import { checkFile, describeDocument } from '../documents/describe'

export const MAX_ATTACHMENTS = 10
const NONE: DraftAttachment[] = []

export interface AttachmentView {
  id: string
  fileName: string
  state: 'working' | 'ready' | 'failed'
  detail: string
  canRetry: boolean
}

export function useAttachments(draftKey: string) {
  const queryClient = useQueryClient()
  const list = useComposerStore((s) => s.attachments[draftKey] ?? NONE)
  const documents = useQueries({ queries: list.map((a) => ({ ...documentQuery(a.documentId ?? a.id), enabled: !!a.documentId })) })

  const items = list.map((a, i): AttachmentView => {
    const base = { id: a.id, fileName: a.fileName }
    if (a.error) return { ...base, state: 'failed', detail: a.error, canRetry: false }
    const query = documents[i]
    if (query?.error instanceof ApiError && query.error.status === 404) {
      return { ...base, state: 'failed', detail: 'This file was deleted.', canRetry: false }
    }
    const doc = query?.data
    if (!a.documentId || !doc) return { ...base, state: 'working', detail: 'Uploading…', canRetry: false }
    return { ...base, state: doc.status === 'processing' ? 'working' : doc.status, detail: describeDocument(doc), canRetry: doc.status === 'failed' }
  })

  const attach = useCallback(
    (files: File[]) => {
      const store = useComposerStore.getState()
      const room = MAX_ATTACHMENTS - (store.attachments[draftKey]?.length ?? 0)
      if (files.length > room) toastError(`Attach up to ${MAX_ATTACHMENTS} files per message.`)
      const added = files.slice(0, Math.max(0, room)).map((file) => ({ file, id: crypto.randomUUID(), error: checkFile(file) ?? undefined }))
      if (added.length === 0) return
      store.setAttachments(draftKey, (l) => [...l, ...added.map(({ file, id, error }) => ({ id, fileName: file.name, mimeType: file.type, sizeBytes: file.size, error }))])

      const patch = (id: string, change: Partial<DraftAttachment>) =>
        store.setAttachments(draftKey, (l) => l.map((a) => (a.id === id ? { ...a, ...change } : a)))
      for (const { file, id, error } of added) {
        if (error) continue
        uploadDocument(file, { forChat: true }).then(
          (doc) => {
            // Removed while it was uploading: don't leave the file on the server.
            if (!useComposerStore.getState().attachments[draftKey]?.some((a) => a.id === id)) return void deleteDocument(doc.id).catch(() => {})
            queryClient.setQueryData(queryKeys.document(doc.id), doc)
            patch(id, { documentId: doc.id, mimeType: doc.mimeType })
          },
          (e: unknown) => patch(id, { error: e instanceof ApiError ? e.message : 'Couldn’t upload. Remove it and try again.' }),
        )
      }
    },
    [draftKey, queryClient],
  )

  const remove = useCallback(
    (id: string) => {
      const store = useComposerStore.getState()
      const documentId = store.attachments[draftKey]?.find((a) => a.id === id)?.documentId
      store.setAttachments(draftKey, (l) => l.filter((a) => a.id !== id))
      // Best effort: the server deletes files that were never sent after 24 hours.
      if (documentId) void deleteDocument(documentId).catch(() => {})
    },
    [draftKey],
  )

  const retry = useCallback(
    async (id: string) => {
      const documentId = useComposerStore.getState().attachments[draftKey]?.find((a) => a.id === id)?.documentId
      if (!documentId) return
      try {
        queryClient.setQueryData(queryKeys.document(documentId), await reprocessDocument(documentId))
      } catch (e) {
        toastError(e instanceof ApiError ? e.message : 'Couldn’t retry this file.')
      }
    },
    [draftKey, queryClient],
  )

  return { items, attach, remove, retry, allReady: items.every((a) => a.state === 'ready') }
}
