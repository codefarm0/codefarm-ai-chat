/** What the global shortcuts act on, registered by whichever page owns it. */
import { create } from 'zustand'

interface ShortcutsState {
  helpOpen: boolean
  setHelpOpen: (open: boolean) => void
  /** Set by the chat page while an answer is being generated. */
  stop: (() => void) | null
  setStop: (stop: (() => void) | null) => void
}

export const useShortcutsStore = create<ShortcutsState>()((set) => ({
  helpOpen: false,
  setHelpOpen: (helpOpen) => set({ helpOpen }),
  stop: null,
  setStop: (stop) => set({ stop }),
}))

export const COMPOSER_ID = 'composer-input'
export const SEARCH_ID = 'sidebar-search'
