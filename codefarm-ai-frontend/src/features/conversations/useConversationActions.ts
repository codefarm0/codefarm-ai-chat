/**
 * Rename, archive, restore, delete, export and change model. Each writes through the API and
 * then updates or invalidates the cached lists, so the sidebar, search and header agree.
 */
import { useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { deleteConversation, exportConversation, updateConversation, type ExportFormat } from '@/api/mutations'
import { queryKeys } from '@/api/queries'
import type { Conversation, UpdateConversationRequest } from '@/api/types'

/** Saves a Blob through a temporary link. */
export function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}

export function useConversationActions() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const location = useLocation()

  const update = useCallback(
    async (id: string, patch: UpdateConversationRequest) => {
      const updated = await updateConversation(id, patch)
      queryClient.setQueryData<Conversation>(queryKeys.conversation(id), updated)
      await queryClient.invalidateQueries({ queryKey: queryKeys.allConversations })
      return updated
    },
    [queryClient],
  )

  const rename = useCallback((id: string, title: string) => update(id, { title }), [update])
  const archive = useCallback((id: string) => update(id, { status: 'archived' }), [update])
  const restore = useCallback((id: string) => update(id, { status: 'active' }), [update])
  const move = useCallback((id: string, projectId: string | null) => update(id, { projectId }), [update])
  const setModel = useCallback((id: string, defaultModelId: string) => update(id, { defaultModelId }), [update])
  const setAssistant = useCallback((id: string, assistantId: string | null) => update(id, { assistantId }), [update])

  const remove = useCallback(
    async (id: string) => {
      await deleteConversation(id)
      // Leave the page first, so nothing refetches the chat that no longer exists.
      if (location.pathname === `/c/${id}`) await navigate('/')
      queryClient.removeQueries({ queryKey: queryKeys.conversation(id) })
      // Its attached files are deleted with it.
      void queryClient.invalidateQueries({ queryKey: queryKeys.allDocuments })
      void queryClient.invalidateQueries({ queryKey: ['document'] })
      await queryClient.invalidateQueries({ queryKey: queryKeys.allConversations })
    },
    [location.pathname, navigate, queryClient],
  )

  const exportAs = useCallback(async (id: string, format: ExportFormat) => {
    const { blob, fileName } = await exportConversation(id, format)
    downloadBlob(blob, fileName)
  }, [])

  return { move, rename, archive, restore, remove, exportAs, setModel, setAssistant }
}
