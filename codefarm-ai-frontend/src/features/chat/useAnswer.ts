/**
 * One view of an assistant answer, whichever source is fresher: the live stream while this
 * tab is following it, otherwise the stored message (plus its generation for error details).
 */
import { useGeneration } from '@/api/queries'
import type { ContentPart, ErrorCode, GenerationStatus, Message, MessageStatus, Usage } from '@/api/types'
import { useStream } from '@/stores/streams'

const FROM_MESSAGE: Record<MessageStatus, GenerationStatus> = {
  pending: 'queued',
  streaming: 'running',
  complete: 'completed',
  failed: 'failed',
  cancelled: 'cancelled',
  interrupted: 'interrupted',
}

export const isActive = (s: GenerationStatus) => s === 'queued' || s === 'running' || s === 'awaiting_approval'

export interface AnswerView {
  status: GenerationStatus
  content: ContentPart[]
  text: string
  queuePosition?: number
  reconnecting: boolean
  error?: { code: ErrorCode; message: string; retryable: boolean }
  finishReason?: string | null
  usage?: Usage | null
  modelId?: string | null
  pendingApproval?: NonNullable<ReturnType<typeof useStream>>['answer']['pendingApproval']
}

export function useAnswer(message: Message): AnswerView {
  const live = useStream(message.generationId)
  const status = live?.answer.status ?? FROM_MESSAGE[message.status]
  const ended = !isActive(status)
  const generation = useGeneration(message.generationId, !live && ended).data

  // Once the stored copy has ended too, it wins: the server removes citation markers that match
  // no source when it saves the answer, so the streamed text can still contain them.
  const storedEnded = message.status !== 'pending' && message.status !== 'streaming'
  const content = live && live.answer.content.length > 0 && !(ended && storedEnded) ? live.answer.content : message.content
  const text = content.map((p) => (p.type === 'text' ? p.text : '')).join('')

  const restError =
    generation?.errorCode && (status === 'failed' || status === 'interrupted')
      ? { code: generation.errorCode, message: generation.errorDetail ?? 'This answer did not finish.', retryable: true }
      : undefined

  return {
    status,
    content,
    text,
    queuePosition: live?.answer.queuePosition,
    reconnecting: !!live && live.connection === 'reconnecting' && !ended,
    error: live?.answer.error ?? restError,
    finishReason: live?.answer.finishReason ?? generation?.finishReason,
    usage: live?.answer.usage ?? generation?.usage,
    modelId: live?.answer.modelId ?? message.modelId,
    pendingApproval: live?.answer.pendingApproval,
  }
}
