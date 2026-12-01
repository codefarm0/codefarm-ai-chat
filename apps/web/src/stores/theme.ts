import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export type ThemePreference = 'system' | 'light' | 'dark'

interface ThemeState {
  preference: ThemePreference
  setPreference: (p: ThemePreference) => void
}

export const useThemeStore = create<ThemeState>()(
  persist((set) => ({ preference: 'system', setPreference: (preference) => set({ preference }) }), {
    name: 'codefarm.theme',
  }),
)

const media = () => window.matchMedia?.('(prefers-color-scheme: dark)')

function apply(preference: ThemePreference) {
  const dark = preference === 'dark' || (preference === 'system' && media()?.matches === true)
  document.documentElement.classList.toggle('dark', dark)
}

/** Keeps the `dark` class on <html> in sync with the preference and the OS setting. */
export function initTheme() {
  apply(useThemeStore.getState().preference)
  useThemeStore.subscribe((s) => apply(s.preference))
  media()?.addEventListener('change', () => apply(useThemeStore.getState().preference))
}
