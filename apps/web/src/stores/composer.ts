/**
 * Composer drafts and send errors, per conversation ('new' for the welcome screen).
 * Kept outside components so a draft survives switching conversations, and so a failed send
 * can put the text back even though the page moved from the welcome screen to the new chat.
 */
import { create } from 'zustand'

export const NEW_CHAT = 'new'
export const projectDraftKey = (projectId: string) => `project:${projectId}`

export interface SendError {
  code?: string
  message: string
}

/** A file chosen for the next message. `documentId` is set once it is uploaded. */
export interface DraftAttachment {
  id: string
  fileName: string
  mimeType: string
  sizeBytes: number
  documentId?: string
  /** Refused here or by the server: it can only be removed. */
  error?: string
}

export interface PendingMessage {
  text: string
  attachments: DraftAttachment[]
}

/** Choices on the welcome screen, applied when the first message creates the chat. */
export interface NewChatOptions {
  modelId?: string
  /** Undefined is the general assistant */
  assistantId?: string
  temporary: boolean
}

interface ComposerState {
  newChat: NewChatOptions
  setNewChat: (patch: Partial<NewChatOptions>) => void
  drafts: Record<string, string>
  errors: Record<string, SendError | undefined>
  attachments: Record<string, DraftAttachment[] | undefined>
  setAttachments: (key: string, change: (list: DraftAttachment[]) => DraftAttachment[]) => void
  /** The message being sent, shown until the thread reloads with it. */
  pending: Record<string, PendingMessage | undefined>
  setPending: (key: string, message: PendingMessage | undefined) => void
  setDraft: (key: string, text: string) => void
  setError: (key: string, error: SendError | undefined) => void
}

export const useComposerStore = create<ComposerState>()((set) => ({
  newChat: { temporary: false },
  setNewChat: (patch) => set((s) => ({ newChat: { ...s.newChat, ...patch } })),
  drafts: {},
  errors: {},
  attachments: {},
  setAttachments: (key, change) => set((s) => ({ attachments: { ...s.attachments, [key]: change(s.attachments[key] ?? []) } })),
  pending: {},
  setPending: (key, message) => set((s) => ({ pending: { ...s.pending, [key]: message } })),
  setDraft: (key, text) => set((s) => ({ drafts: { ...s.drafts, [key]: text } })),
  setError: (key, error) => set((s) => ({ errors: { ...s.errors, [key]: error } })),
}))
