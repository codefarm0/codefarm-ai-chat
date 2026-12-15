import { describe, expect, it } from 'vitest'
import { adjacentChat, matchShortcut, type ShortcutKeyEvent } from './shortcuts'

const key = (k: string, mods: Partial<ShortcutKeyEvent> = {}): ShortcutKeyEvent => ({
  key: k,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...mods,
})
const idle = { mac: false, typing: false, editingText: false }
const typing = { mac: false, typing: true, editingText: true }

describe('matchShortcut', () => {
  it('uses ⌘ on macOS and Ctrl elsewhere for new chat', () => {
    expect(matchShortcut(key('k', { ctrlKey: true }), idle)).toBe('newChat')
    expect(matchShortcut(key('K', { ctrlKey: true }), typing)).toBe('newChat')
    expect(matchShortcut(key('k', { metaKey: true }), idle)).toBeNull()
    expect(matchShortcut(key('k', { metaKey: true }), { ...idle, mac: true })).toBe('newChat')
    expect(matchShortcut(key('k', { ctrlKey: true }), { ...idle, mac: true })).toBeNull()
  })

  it('Escape stops and Shift+Escape focuses the composer, even while typing', () => {
    expect(matchShortcut(key('Escape'), typing)).toBe('stop')
    expect(matchShortcut(key('Escape', { shiftKey: true }), typing)).toBe('focusComposer')
    expect(matchShortcut(key('Escape', { ctrlKey: true }), idle)).toBeNull()
  })

  it('plain keys only count when not typing', () => {
    expect(matchShortcut(key('/'), idle)).toBe('search')
    expect(matchShortcut(key('?', { shiftKey: true }), idle)).toBe('help')
    expect(matchShortcut(key('/'), typing)).toBeNull()
    expect(matchShortcut(key('?', { shiftKey: true }), typing)).toBeNull()
  })

  it('Alt+arrows move between chats, but not inside a text field with text', () => {
    expect(matchShortcut(key('ArrowUp', { altKey: true }), idle)).toBe('previousChat')
    expect(matchShortcut(key('ArrowDown', { altKey: true }), { ...idle, typing: true })).toBe('nextChat')
    expect(matchShortcut(key('ArrowDown', { altKey: true }), typing)).toBeNull()
  })

  it('ignores keys during IME composition', () => {
    expect(matchShortcut(key('Escape', { isComposing: true }), idle)).toBeNull()
  })
})

describe('adjacentChat', () => {
  const ids = ['a', 'b', 'c']
  it('moves within the list and stops at the ends', () => {
    expect(adjacentChat(ids, 'b', 1)).toBe('c')
    expect(adjacentChat(ids, 'b', -1)).toBe('a')
    expect(adjacentChat(ids, 'c', 1)).toBeUndefined()
  })
  it('starts from either end when no chat is open', () => {
    expect(adjacentChat(ids, undefined, 1)).toBe('a')
    expect(adjacentChat(ids, 'gone', -1)).toBe('c')
    expect(adjacentChat([], undefined, 1)).toBeUndefined()
  })
})
