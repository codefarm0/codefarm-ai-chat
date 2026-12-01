/**
 * Composer drafts and send errors, per conversation ('new' for the welcome screen).
 * Kept outside components so a draft survives switching conversations, and so a failed send
 * can put the text back even though the page moved from the welcome screen to the new chat.
 */
import { create } from 'zustand'

export const NEW_CHAT = 'new'

export interface SendError {
  code?: string
  message: string
}

interface ComposerState {
  drafts: Record<string, string>
  errors: Record<string, SendError | undefined>
  /** Text being sent, shown as the user's message until the thread reloads with it. */
  pending: Record<string, string | undefined>
  setPending: (key: string, text: string | undefined) => void
  setDraft: (key: string, text: string) => void
  setError: (key: string, error: SendError | undefined) => void
}

export const useComposerStore = create<ComposerState>()((set) => ({
  drafts: {},
  errors: {},
  pending: {},
  setPending: (key, text) => set((s) => ({ pending: { ...s.pending, [key]: text } })),
  setDraft: (key, text) => set((s) => ({ drafts: { ...s.drafts, [key]: text } })),
  setError: (key, error) => set((s) => ({ errors: { ...s.errors, [key]: error } })),
}))
