/** Short notices after an action, such as "Chat archived" with Undo, or an error. */
import { create } from 'zustand'

export interface Toast {
  id: number
  message: string
  tone: 'info' | 'error'
  action?: { label: string; run: () => void }
}

interface ToastState {
  toasts: Toast[]
  show: (toast: Omit<Toast, 'id'>) => void
  dismiss: (id: number) => void
}

const TIMEOUT_MS = 6000
let nextId = 1

export const useToastStore = create<ToastState>()((set, get) => ({
  toasts: [],
  show(toast) {
    const id = nextId++
    // One at a time: a new notice replaces the old one, like a snackbar.
    set({ toasts: [{ ...toast, id }] })
    setTimeout(() => get().dismiss(id), TIMEOUT_MS)
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}))

export const toast = (message: string, action?: Toast['action']) => useToastStore.getState().show({ message, tone: 'info', action })
export const toastError = (message: string) => useToastStore.getState().show({ message, tone: 'error' })
