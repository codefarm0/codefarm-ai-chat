/**
 * App keyboard shortcuts. Matching is a pure function so it can be tested without a browser.
 * "Mod" is ⌘ on macOS and Ctrl elsewhere.
 */
export type ShortcutId = 'newChat' | 'search' | 'stop' | 'focusComposer' | 'previousChat' | 'nextChat' | 'help'

export interface ShortcutKeyEvent {
  key: string
  metaKey: boolean
  ctrlKey: boolean
  altKey: boolean
  shiftKey: boolean
  isComposing?: boolean
}

export interface ShortcutContext {
  mac: boolean
  /** Focus is in a text field, where plain keys type text. */
  typing: boolean
  /** A text field with text in it has focus: Alt+arrows there move the caret. */
  editingText: boolean
}

export const isMac = () => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent)

/** Keys as shown to people, per platform. The composer's Enter keys are listed for the help dialog. */
export function shortcutList(mac: boolean): Array<{ id: ShortcutId | 'send' | 'newline'; keys: string[]; label: string }> {
  const mod = mac ? '⌘' : 'Ctrl'
  const alt = mac ? '⌥' : 'Alt'
  return [
    { id: 'send', keys: ['Enter'], label: 'Send message' },
    { id: 'newline', keys: ['Shift', 'Enter'], label: 'New line in a message' },
    { id: 'stop', keys: ['Esc'], label: 'Stop generating' },
    { id: 'newChat', keys: [mod, 'K'], label: 'New chat' },
    { id: 'search', keys: ['/'], label: 'Search chats' },
    { id: 'focusComposer', keys: ['Shift', 'Esc'], label: 'Focus the message box' },
    { id: 'previousChat', keys: [alt, '↑'], label: 'Previous chat' },
    { id: 'nextChat', keys: [alt, '↓'], label: 'Next chat' },
    { id: 'help', keys: ['?'], label: 'Show keyboard shortcuts' },
  ]
}

/** `aria-keyshortcuts` value for a shortcut, where one applies. */
export const ariaKeys = (id: 'newChat' | 'stop' | 'search', mac: boolean) =>
  ({ newChat: mac ? 'Meta+K' : 'Control+K', stop: 'Escape', search: '/' })[id]

export function matchShortcut(e: ShortcutKeyEvent, ctx: ShortcutContext): ShortcutId | null {
  if (e.isComposing) return null
  const mod = ctx.mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey
  const plain = !e.metaKey && !e.ctrlKey && !e.altKey
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key

  if (mod && !e.altKey && !e.shiftKey && key === 'k') return 'newChat'
  if (e.altKey && !e.metaKey && !e.ctrlKey && !e.shiftKey && !ctx.editingText) {
    if (key === 'ArrowUp') return 'previousChat'
    if (key === 'ArrowDown') return 'nextChat'
  }
  if (key === 'Escape' && plain) return e.shiftKey ? 'focusComposer' : 'stop'
  if (!ctx.typing && plain) {
    if (key === '/' && !e.shiftKey) return 'search'
    if (key === '?') return 'help'
  }
  return null
}

/** The chat after or before `currentId` in sidebar order. From the welcome screen, the first. */
export function adjacentChat(ids: string[], currentId: string | undefined, direction: 1 | -1): string | undefined {
  if (ids.length === 0) return undefined
  const index = currentId ? ids.indexOf(currentId) : -1
  if (index === -1) return direction === 1 ? ids[0] : ids[ids.length - 1]
  return ids[index + direction]
}
