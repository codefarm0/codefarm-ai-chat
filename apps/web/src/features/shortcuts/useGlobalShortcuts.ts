import { useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { useNavigate } from 'react-router'
import { queryKeys } from '@/api/queries'
import type { ConversationPage } from '@/api/types'
import { adjacentChat, isMac, matchShortcut } from './shortcuts'
import { COMPOSER_ID, SEARCH_ID, useShortcutsStore } from './store'

const focusById = (id: string) => {
  const el = document.getElementById(id)
  if (!el || el.offsetParent === null) return false
  el.focus()
  return true
}

/** After a route change the target may not be rendered yet. */
const focusSoon = (id: string) => requestAnimationFrame(() => requestAnimationFrame(() => focusById(id)))

function isTextField(el: EventTarget | null): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false
  return el.isContentEditable || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || (el.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'submit'].includes((el as HTMLInputElement).type))
}

/** A dialog or menu owns the keyboard while it is open (Radix handles its Escape). */
const overlayOpen = () => !!document.querySelector('[role="dialog"][data-state="open"], [role="menu"][data-state="open"]')

export function useGlobalShortcuts({ openMenu }: { openMenu: () => void }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  useEffect(() => {
    const mac = isMac()
    function onKeyDown(e: KeyboardEvent) {
      if (e.defaultPrevented || overlayOpen()) return
      const typing = isTextField(e.target)
      const editingText = typing && ((e.target as HTMLInputElement).value ?? '').length > 0
      const id = matchShortcut(e, { mac, typing, editingText })
      if (!id) return
      const { stop, setHelpOpen } = useShortcutsStore.getState()

      switch (id) {
        case 'newChat':
          e.preventDefault()
          void navigate('/')
          focusSoon(COMPOSER_ID)
          break
        case 'search':
          e.preventDefault()
          if (!focusById(SEARCH_ID)) {
            openMenu()
            focusSoon(SEARCH_ID)
          }
          break
        case 'stop':
          if (stop) {
            e.preventDefault()
            stop()
          }
          break
        case 'focusComposer':
          e.preventDefault()
          focusById(COMPOSER_ID)
          break
        case 'previousChat':
        case 'nextChat': {
          // Read the route and the list now, not from the last render: a second press can
          // arrive before React has re-rendered after the first one navigated.
          const current = /^\/c\/([^/]+)/.exec(window.location.pathname)?.[1]
          const ids = queryClient.getQueryData<ConversationPage>(queryKeys.conversations('active'))?.items.map((c) => c.id) ?? []
          const next = adjacentChat(ids, current, id === 'nextChat' ? 1 : -1)
          if (next) {
            e.preventDefault()
            void navigate(`/c/${next}`)
          }
          break
        }
        case 'help':
          e.preventDefault()
          setHelpOpen(true)
          break
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [navigate, openMenu, queryClient])
}
