/** Plain async calls for the chat actions. Components wrap them with state as needed. */
import { api, ApiError, unwrap } from './client'

export const createConversation = () => unwrap(api.POST('/conversations', { body: {} }))

export const sendMessage = (conversationId: string, text: string, clientMessageId: string) =>
  unwrap(
    api.POST('/conversations/{conversationId}/messages', {
      params: { path: { conversationId } },
      body: { clientMessageId, text },
    }),
  )

export const regenerateMessage = (messageId: string) =>
  unwrap(api.POST('/messages/{messageId}/regenerate', { params: { path: { messageId } }, body: {} }))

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
