/**
 * Chat actions shared by the page, the composer and each message: send, edit, stop, retry,
 * switch version, feedback, approve. Every action that starts a generation subscribes to its
 * stream right away, and refreshes the thread and the sidebar when the stream ends, so REST
 * becomes the source of truth.
 */
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'
import { useNavigate } from 'react-router'
import { ApiError } from '@/api/client'
import {
  approveToolExecution,
  cancelGeneration,
  createConversation,
  editMessage,
  regenerateMessage,
  rejectToolExecution,
  sendMessage,
  setActiveLeaf,
  setFeedback,
} from '@/api/mutations'
import { conversationQuery, queryKeys, threadQuery } from '@/api/queries'
import type { Conversation, FeedbackRating, MessageThread } from '@/api/types'
import { NEW_CHAT, projectDraftKey, useComposerStore, type SendError } from '@/stores/composer'
import { startStream } from '@/stores/streams'
import { toastError } from '@/stores/toast'

export function toSendError(e: unknown): SendError {
  if (e instanceof ApiError) return { code: e.code, message: e.message }
  return { message: 'Couldn’t reach the server. Check your connection and try again.' }
}

const TITLE_CHECKS = 20
const TITLE_CHECK_MS = 1500

/**
 * A chat gets its title from a background job, soon after the first answer. Looks for it until it
 * is there, and gives up quietly: the next visit shows it as well.
 */
export async function followTitle(queryClient: QueryClient, conversationId: string) {
  const key = queryKeys.conversation(conversationId)
  for (let i = 0; i < TITLE_CHECKS; i++) {
    const chat = queryClient.getQueryData<Conversation>(key)
    if (!chat || chat.titleSource !== 'default' || chat.isTemporary) return
    await new Promise((resolve) => setTimeout(resolve, TITLE_CHECK_MS))
    const fresh = await queryClient.fetchQuery({ ...conversationQuery(conversationId), staleTime: 0 }).catch(() => undefined)
    if (fresh && fresh.titleSource !== 'default') {
      await queryClient.invalidateQueries({ queryKey: queryKeys.allConversations })
      return
    }
  }
}

export function useChatActions() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()

  const refresh = useCallback(
    async (conversationId: string, generationId?: string) => {
      if (generationId) void queryClient.invalidateQueries({ queryKey: queryKeys.generation(generationId) })
      void queryClient.invalidateQueries({ queryKey: queryKeys.allConversations })
      void queryClient.invalidateQueries({ queryKey: queryKeys.conversation(conversationId), exact: true })
      // A load that started before this change (for example the empty thread of a chat that
      // was just created) would otherwise be reused, and the new messages would be missing.
      await queryClient.cancelQueries({ queryKey: queryKeys.thread(conversationId), exact: true })
      await queryClient.fetchQuery({ ...threadQuery(conversationId), staleTime: 0 })
    },
    [queryClient],
  )

  const follow = useCallback(
    (conversationId: string, generationId: string) =>
      startStream(generationId, {
        onEnd: (answer) =>
          void refresh(conversationId, generationId)
            .then(() => (answer.status === 'completed' ? followTitle(queryClient, conversationId) : undefined))
            .catch(() => {}),
      }),
    [queryClient, refresh],
  )

  const send = useCallback(
    async (conversationId: string | undefined, text: string, projectId?: string) => {
      const store = useComposerStore.getState()
      const origin = conversationId ?? (projectId ? projectDraftKey(projectId) : NEW_CHAT)
      store.setError(origin, undefined)
      store.setDraft(origin, '')
      const files = store.attachments[origin] ?? []
      store.setAttachments(origin, () => [])
      let id = conversationId
      try {
        if (!id) {
          const { modelId, assistantId, temporary } = store.newChat
          const created = await createConversation({
            ...(modelId ? { modelId } : {}),
            // A project keeps its chats, so they are never temporary.
            ...(projectId ? { projectId } : { isTemporary: temporary, ...(assistantId ? { assistantId } : {}) }),
          })
          id = created.id
          queryClient.setQueryData(queryKeys.conversation(id), created)
          // The next new chat starts as a normal one again.
          if (!projectId) store.setNewChat({ temporary: false, assistantId: undefined })
          void navigate(`/c/${id}`)
        }
        store.setPending(id, { text, attachments: files })
        const accepted = await sendMessage(id, text, crypto.randomUUID(), files.flatMap((f) => f.documentId ?? []))
        follow(id, accepted.generationId)
        if (files.length > 0) void queryClient.invalidateQueries({ queryKey: queryKeys.allDocuments })
        await refresh(id)
      } catch (e) {
        const key = id ?? origin
        store.setDraft(key, text)
        store.setAttachments(key, (added) => [...files, ...added])
        store.setError(key, toSendError(e))
        if (id) void refresh(id).catch(() => {})
      } finally {
        if (id) store.setPending(id, undefined)
      }
    },
    [follow, navigate, queryClient, refresh],
  )

  /** Sends an edited version of a user message. Throws so the edit box can show the error. */
  const edit = useCallback(
    async (conversationId: string, userMessageId: string, text: string) => {
      const accepted = await editMessage(userMessageId, text, crypto.randomUUID())
      follow(conversationId, accepted.generationId)
      await refresh(conversationId)
    },
    [follow, refresh],
  )

  /**
   * Retry or regenerate an answer: a new sibling answer to the same user message, with the
   * model currently chosen for the conversation.
   */
  const retry = useCallback(
    async (conversationId: string, assistantMessageId: string) => {
      const modelId = queryClient.getQueryData<Conversation>(queryKeys.conversation(conversationId))?.defaultModelId
      const accepted = await regenerateMessage(assistantMessageId, modelId)
      follow(conversationId, accepted.generationId)
      await refresh(conversationId)
    },
    [follow, queryClient, refresh],
  )

  /** Shows another version of a message. The server stores the choice, so it survives a refresh. */
  const switchVersion = useCallback(
    async (conversationId: string, messageId: string) => {
      const thread = await setActiveLeaf(conversationId, messageId)
      queryClient.setQueryData(queryKeys.thread(conversationId), thread)
      void queryClient.invalidateQueries({ queryKey: queryKeys.conversation(conversationId), exact: true })
    },
    [queryClient],
  )

  /** Optimistic: the thumb changes at once and goes back if the server refuses. */
  const rate = useCallback(
    async (conversationId: string, messageId: string, rating: FeedbackRating | null) => {
      const key = queryKeys.thread(conversationId)
      const setRating = (value: FeedbackRating | null) =>
        queryClient.setQueryData<MessageThread>(key, (t) =>
          t && { ...t, messages: t.messages.map((m) => (m.id === messageId ? { ...m, feedback: value } : m)) },
        )
      const before = queryClient.getQueryData<MessageThread>(key)?.messages.find((m) => m.id === messageId)?.feedback ?? null
      setRating(rating)
      try {
        await setFeedback(messageId, rating)
      } catch (e) {
        setRating(before)
        throw e
      }
    },
    [queryClient],
  )

  const stop = useCallback(async (generationId: string) => {
    try {
      await cancelGeneration(generationId)
    } catch (e) {
      toastError(`Couldn’t stop this answer. ${toSendError(e).message}`)
    }
  }, [])

  return { send, edit, retry, switchVersion, rate, stop, approve: approveToolExecution, reject: rejectToolExecution, follow }
}
