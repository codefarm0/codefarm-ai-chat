/**
 * Chat actions shared by the page, the composer and each answer: send, stop, retry, approve.
 * Every action that starts a generation subscribes to its stream right away, and refreshes
 * the thread and the sidebar when the stream ends, so REST becomes the source of truth.
 */
import { useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'
import { useNavigate } from 'react-router'
import { ApiError } from '@/api/client'
import { cancelGeneration, createConversation, decideToolExecution, regenerateMessage, sendMessage } from '@/api/mutations'
import { queryKeys, threadQuery } from '@/api/queries'
import { NEW_CHAT, useComposerStore, type SendError } from '@/stores/composer'
import { startStream } from '@/stores/streams'

export function toSendError(e: unknown): SendError {
  if (e instanceof ApiError) return { code: e.code, message: e.message }
  return { message: 'Couldn’t reach the server. Check your connection and try again.' }
}

export function useChatActions() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()

  const refresh = useCallback(
    async (conversationId: string, generationId?: string) => {
      if (generationId) void queryClient.invalidateQueries({ queryKey: queryKeys.generation(generationId) })
      void queryClient.invalidateQueries({ queryKey: queryKeys.conversations() })
      void queryClient.invalidateQueries({ queryKey: queryKeys.conversation(conversationId) })
      // A load that started before this change (for example the empty thread of a chat that
      // was just created) would otherwise be reused, and the new messages would be missing.
      await queryClient.cancelQueries({ queryKey: queryKeys.thread(conversationId), exact: true })
      await queryClient.fetchQuery({ ...threadQuery(conversationId), staleTime: 0 })
    },
    [queryClient],
  )

  const follow = useCallback(
    (conversationId: string, generationId: string) =>
      startStream(generationId, { onEnd: () => void refresh(conversationId, generationId) }),
    [refresh],
  )

  const send = useCallback(
    async (conversationId: string | undefined, text: string) => {
      const store = useComposerStore.getState()
      store.setError(conversationId ?? NEW_CHAT, undefined)
      store.setDraft(conversationId ?? NEW_CHAT, '')
      let id = conversationId
      try {
        if (!id) {
          const created = await createConversation()
          id = created.id
          queryClient.setQueryData(queryKeys.conversation(id), created)
          void navigate(`/c/${id}`)
        }
        store.setPending(id, text)
        const accepted = await sendMessage(id, text, crypto.randomUUID())
        follow(id, accepted.generationId)
        await refresh(id)
      } catch (e) {
        const key = id ?? NEW_CHAT
        store.setDraft(key, text)
        store.setError(key, toSendError(e))
        if (id) void refresh(id).catch(() => {})
      } finally {
        if (id) store.setPending(id, undefined)
      }
    },
    [follow, navigate, queryClient, refresh],
  )

  /** Retry or regenerate an answer: a new sibling answer to the same user message. */
  const retry = useCallback(
    async (conversationId: string, assistantMessageId: string) => {
      const accepted = await regenerateMessage(assistantMessageId)
      follow(conversationId, accepted.generationId)
      await refresh(conversationId)
    },
    [follow, refresh],
  )

  const stop = useCallback((generationId: string) => cancelGeneration(generationId), [])

  const decide = useCallback((executionId: string, approve: boolean) => decideToolExecution(executionId, approve), [])

  return { send, retry, stop, decide, follow }
}
