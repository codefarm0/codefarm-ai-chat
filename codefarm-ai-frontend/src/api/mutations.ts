/** Plain async calls for the chat actions. Components wrap them with state as needed. */
import { api, ApiError, unwrap } from './client'
import type {
  CreateAssistantRequest,
  CreateMemoryRequest,
  CreateProjectRequest,
  FeedbackRating,
  LoginRequest,
  RegisterRequest,
  UpdateAssistantRequest,
  UpdateConversationRequest,
  UpdateMemoryRequest,
  UpdateProjectRequest,
  UpdateSettingsRequest,
  UpdateUserRequest,
} from './types'

export const createConversation = (body: { modelId?: string; isTemporary?: boolean; projectId?: string; assistantId?: string } = {}) =>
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
  return { blob: data as Blob, fileName: fileNameOf(response) ?? (format === 'json' ? 'conversation.json' : 'conversation.md') }
}

const fileNameOf = (response: Response) => /filename="?([^";]+)"?/.exec(response.headers.get('Content-Disposition') ?? '')?.[1]

export async function exportAccount() {
  const { data, error, response } = await api.GET('/account/export', { parseAs: 'blob' })
  if (!response.ok || !data) throw new ApiError(response.status, error as never)
  return { blob: data as Blob, fileName: fileNameOf(response) ?? 'codefarm-ai-export.json' }
}

export const deleteAccount = (password: string) => unwrap(api.DELETE('/account', { body: { password } }))
export const updateCurrentUser = (body: UpdateUserRequest) => unwrap(api.PATCH('/auth/me', { body }))
export const updateSettings = (body: UpdateSettingsRequest) => unwrap(api.PATCH('/settings', { body }))

export const createMemory = (body: CreateMemoryRequest) => unwrap(api.POST('/memories', { body }))
export const updateMemory = (memoryId: string, body: UpdateMemoryRequest) =>
  unwrap(api.PATCH('/memories/{memoryId}', { params: { path: { memoryId } }, body }))
export const deleteMemory = (memoryId: string) => unwrap(api.DELETE('/memories/{memoryId}', { params: { path: { memoryId } } }))
export const deleteAllMemories = () => unwrap(api.DELETE('/memories'))

export const createAssistant = (body: CreateAssistantRequest) => unwrap(api.POST('/assistants', { body }))
export const updateAssistant = (assistantId: string, body: UpdateAssistantRequest) =>
  unwrap(api.PATCH('/assistants/{assistantId}', { params: { path: { assistantId } }, body }))
export const deleteAssistant = (assistantId: string) =>
  unwrap(api.DELETE('/assistants/{assistantId}', { params: { path: { assistantId } } }))

export const sendMessage = (conversationId: string, text: string, clientMessageId: string, attachmentIds: string[] = []) =>
  unwrap(
    api.POST('/conversations/{conversationId}/messages', {
      params: { path: { conversationId } },
      body: { clientMessageId, text, ...(attachmentIds.length > 0 ? { attachmentIds } : {}) },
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

/** `args` replaces the model's arguments with the ones the user edited. */
export const approveToolExecution = (executionId: string, args?: Record<string, unknown>) =>
  unwrap(
    api.POST('/tool-executions/{executionId}/approve', {
      params: { path: { executionId } },
      ...(args ? { body: { arguments: args } } : {}),
    }),
  )

export const rejectToolExecution = (executionId: string) =>
  unwrap(api.POST('/tool-executions/{executionId}/reject', { params: { path: { executionId } } }))

export const createProject = (body: CreateProjectRequest) => unwrap(api.POST('/projects', { body }))

export const updateProject = (projectId: string, body: UpdateProjectRequest) =>
  unwrap(api.PATCH('/projects/{projectId}', { params: { path: { projectId } }, body }))

export const deleteProject = (projectId: string) => unwrap(api.DELETE('/projects/{projectId}', { params: { path: { projectId } } }))

/** Goes to the library unless it is for a project or a chat message. */
export const uploadDocument = (
  file: File,
  { projectId, forChat = false, path }: { projectId?: string; forChat?: boolean; path?: string } = {},
) =>
  unwrap(
    api.POST('/documents', {
      // The contract types binary parts as strings; the serializer below sends the real file.
      body: { file: file as unknown as string, forChat, ...(projectId ? { projectId } : {}), ...(path ? { path } : {}) },
      bodySerializer(body) {
        const form = new FormData()
        form.set('file', body.file as unknown as File)
        if (body.forChat) form.set('forChat', 'true')
        if (body.projectId) form.set('projectId', body.projectId)
        if (body.path) form.set('path', body.path)
        return form
      },
    }),
  )

export const deleteDocument = (documentId: string) => unwrap(api.DELETE('/documents/{documentId}', { params: { path: { documentId } } }))

export const reprocessDocument = (documentId: string) =>
  unwrap(api.POST('/documents/{documentId}/reprocess', { params: { path: { documentId } } }))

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
