import { useEffect, useRef } from 'react'
import { useBlocker } from 'react-router'
import { ConfirmDialog } from './ConfirmDialog'

/**
 * Asks before leaving a form with unsaved changes. Render `dialog`, and call `allow()` just
 * before navigating away after a successful save.
 */
export function useUnsavedGuard(dirty: boolean) {
  const allowed = useRef(false)
  const leaving = useRef(false)
  const focused = useRef<HTMLElement | null>(null)
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) => {
      // Signing out has already ended the session, so there is nothing left to save to.
      const block = dirty && !allowed.current && currentLocation.pathname !== nextLocation.pathname && nextLocation.pathname !== '/login'
      if (block) focused.current = document.activeElement as HTMLElement | null
      return block
    },
  )

  // Closing or reloading the tab: the browser shows its own question.
  useEffect(() => {
    if (!dirty) return
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [dirty])

  const dialog =
    blocker.state === 'blocked' ? (
      <ConfirmDialog
        title="Discard changes?"
        description="You have changes that aren’t saved."
        confirmLabel="Discard changes"
        busyLabel="Discarding…"
        failure="Couldn’t leave this page. Try again."
        onConfirm={async () => {
          leaving.current = true
          blocker.proceed()
        }}
        onClose={() => {
          if (!leaving.current) blocker.reset()
          leaving.current = false
        }}
        returnFocus={() => focused.current?.focus()}
      />
    ) : null

  return {
    dialog,
    allow: () => {
      allowed.current = true
    },
  }
}
