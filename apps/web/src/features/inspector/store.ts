import { create } from 'zustand'

/** Which answer the Under the hood panel shows. Null when the panel is closed. */
interface InspectorState {
  messageId: string | null
  toggle: (messageId: string) => void
  close: () => void
}

export const useInspector = create<InspectorState>()((set) => ({
  messageId: null,
  toggle: (messageId) => set((s) => ({ messageId: s.messageId === messageId ? null : messageId })),
  close: () => set({ messageId: null }),
}))
