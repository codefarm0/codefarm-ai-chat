/**
 * Folds generation events into an answer. Pure and immutable.
 *
 * Used by the mock server to build the stored assistant message, and by the client
 * streaming store (F1) to render a live answer, so both sides agree by construction.
 */
import type {
  ContentPart,
  ErrorCode,
  FinishReason,
  GenerationEvent,
  GenerationStatus,
  ToolCallPart,
  Usage,
} from './types'

export interface AnswerState {
  status: GenerationStatus
  content: ContentPart[]
  lastEventId: number
  modelId?: string
  contextWindow?: number
  queuePosition?: number
  usage?: Usage
  finishReason?: FinishReason
  error?: { code: ErrorCode; message: string; retryable: boolean }
  /** Execution awaiting the user's decision, if any */
  pendingApproval?: { executionId: string; name: string; arguments: Record<string, unknown>; reason?: string; expiresAt: string }
}

export const initialAnswer = (): AnswerState => ({ status: 'queued', content: [], lastEventId: 0 })

function appendText(content: ContentPart[], type: 'text' | 'reasoning', text: string): ContentPart[] {
  const last = content[content.length - 1]
  if (last && last.type === type) {
    return [...content.slice(0, -1), { ...last, text: last.text + text }]
  }
  return [...content, { type, text }]
}

function updateTool(
  content: ContentPart[],
  executionId: string,
  patch: Partial<ToolCallPart>,
): ContentPart[] {
  return content.map((p) => (p.type === 'tool_call' && p.executionId === executionId ? { ...p, ...patch } : p))
}

export function applyEvent(state: AnswerState, ev: GenerationEvent): AnswerState {
  // Replayed or duplicate events are ignored, so resume can never repeat text.
  if (ev.id <= state.lastEventId) return state
  const next: AnswerState = { ...state, lastEventId: ev.id }

  switch (ev.event) {
    case 'generation_queued':
      return { ...next, status: 'queued', queuePosition: ev.data.position }
    case 'generation_started':
      return {
        ...next,
        status: 'running',
        queuePosition: undefined,
        modelId: ev.data.modelId,
        contextWindow: ev.data.contextWindow,
      }
    case 'thinking_delta':
      return { ...next, content: appendText(state.content, 'reasoning', ev.data.text) }
    case 'content_delta':
      return { ...next, content: appendText(state.content, 'text', ev.data.text) }
    case 'tool_call_requested':
      return {
        ...next,
        content: [
          ...state.content,
          { type: 'tool_call', executionId: ev.data.executionId, name: ev.data.name, arguments: ev.data.arguments, status: 'requested' },
        ],
      }
    case 'tool_approval_required': {
      const exists = state.content.some((p) => p.type === 'tool_call' && p.executionId === ev.data.executionId)
      const content = exists
        ? updateTool(state.content, ev.data.executionId, { status: 'awaiting_approval' })
        : [
            ...state.content,
            {
              type: 'tool_call' as const,
              executionId: ev.data.executionId,
              name: ev.data.name,
              arguments: ev.data.arguments,
              status: 'awaiting_approval' as const,
            },
          ]
      const { v: _v, ...approval } = ev.data
      return { ...next, status: 'awaiting_approval', content, pendingApproval: approval }
    }
    case 'tool_call_started':
      return {
        ...next,
        status: 'running',
        pendingApproval: undefined,
        content: updateTool(state.content, ev.data.executionId, {
          status: 'running',
          // Present when the user edited them before approving.
          ...(ev.data.arguments !== undefined ? { arguments: ev.data.arguments } : {}),
        }),
      }
    case 'tool_call_completed':
      return {
        ...next,
        status: 'running',
        pendingApproval: undefined,
        content: updateTool(state.content, ev.data.executionId, {
          status: ev.data.status,
          durationMs: ev.data.durationMs,
          ...(ev.data.summary !== undefined ? { summary: ev.data.summary } : {}),
          ...(ev.data.results !== undefined ? { results: ev.data.results } : {}),
        }),
      }
    case 'citation': {
      const { v: _v, ...citation } = ev.data
      return { ...next, content: [...state.content, { type: 'citation', ...citation }] }
    }
    case 'usage': {
      const { v: _v, ...usage } = ev.data
      return { ...next, usage }
    }
    case 'generation_completed':
      return { ...next, status: 'completed', finishReason: ev.data.finishReason, pendingApproval: undefined }
    case 'generation_failed':
      return {
        ...next,
        status: ev.data.code === 'INTERRUPTED' ? 'interrupted' : 'failed',
        pendingApproval: undefined,
        error: { code: ev.data.code, message: ev.data.message, retryable: ev.data.retryable },
      }
    case 'generation_cancelled':
      return { ...next, status: 'cancelled', pendingApproval: undefined }
  }
}

/** Message status for a generation status. */
export function messageStatusFor(status: GenerationStatus) {
  switch (status) {
    case 'queued':
      return 'pending' as const
    case 'running':
    case 'awaiting_approval':
      return 'streaming' as const
    case 'completed':
      return 'complete' as const
    case 'failed':
      return 'failed' as const
    case 'cancelled':
      return 'cancelled' as const
    case 'interrupted':
      return 'interrupted' as const
  }
}
