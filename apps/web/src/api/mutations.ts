/** Plain async calls for the chat actions. Components wrap them with state as needed. */
import { api, ApiError, unwrap } from './client'
import type { FeedbackRating, LoginRequest, RegisterRequest, UpdateConversationRequest } from './types'

export const createConversation = (body: { modelId?: string; isTemporary?: boolean } = {}) =>
  unwrap(api.POST('/conversations', { body }))

export const updateConversation = (conversationId: string, body: UpdateConversationRequest) =>
  unwrap(api.PATCH('/conversations/{conversationId}', { params: { path: { conversationId } }, body }))

export const deleteConversation = (conversationId: string) =>
  unwrap(api.DELETE('/conversations/{conversationId}', { params: { path: { conversationId } } }))

export type ExportFormat = 'markdown' | 'json'

/** The export as a file: the server names it in Content-Disposition. */
export async function exportConversation(conversationId: string, format: ExportFormat) {
  const { data, error, response } = await api.GET('/conversations/{conversationId}/export', {
    params: { path: { conversationId }, query: { format } },
    parseAs: 'blob',
  })
  if (!response.ok || !data) throw new ApiError(response.status, error as never)
  const name = /filename="?([^";]+)"?/.exec(response.headers.get('Content-Disposition') ?? '')?.[1]
  return { blob: data as Blob, fileName: name ?? (format === 'json' ? 'conversation.json' : 'conversation.md') }
}

export const sendMessage = (conversationId: string, text: string, clientMessageId: string, modelId?: string) =>
  unwrap(
    api.POST('/conversations/{conversationId}/messages', {
      params: { path: { conversationId } },
      body: { clientMessageId, text, ...(modelId ? { modelId } : {}) },
    }),
  )

export const editMessage = (messageId: string, text: string, clientMessageId: string) =>
  unwrap(api.POST('/messages/{messageId}/edit', { params: { path: { messageId } }, body: { clientMessageId, text } }))

export const regenerateMessage = (messageId: string, modelId?: string) =>
  unwrap(api.POST('/messages/{messageId}/regenerate', { params: { path: { messageId } }, body: modelId ? { modelId } : {} }))

export const setActiveLeaf = (conversationId: string, messageId: string) =>
  unwrap(api.PUT('/conversations/{conversationId}/active-leaf', { params: { path: { conversationId } }, body: { messageId } }))

export const setFeedback = (messageId: string, rating: FeedbackRating | null) =>
  unwrap(api.PUT('/messages/{messageId}/feedback', { params: { path: { messageId } }, body: { rating } }))

export const decideToolExecution = (executionId: string, approve: boolean) =>
  unwrap(
    api.POST(approve ? '/tool-executions/{executionId}/approve' : '/tool-executions/{executionId}/reject', {
      params: { path: { executionId } },
    }),
  )

/** Stop generating. A 409 means it already ended, which is fine. */
export async function cancelGeneration(generationId: string) {
  try {
    await unwrap(api.POST('/generations/{generationId}/cancel', { params: { path: { generationId } } }))
  } catch (e) {
    if (!(e instanceof ApiError && e.code === 'GENERATION_ENDED')) throw e
  }
}

export const login = (body: LoginRequest) => unwrap(api.POST('/auth/login', { body }))
export const register = (body: RegisterRequest) => unwrap(api.POST('/auth/register', { body }))
export const logout = () => unwrap(api.POST('/auth/logout'))
