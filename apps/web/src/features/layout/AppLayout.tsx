import { useCallback, useEffect, useState } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router'
import { ApiError } from '@/api/client'
import { useCurrentUser } from '@/api/queries'
import { Logo } from '@/components/Logo'
import { Button } from '@/components/ui/button'
import { Dialog, DrawerContent } from '@/components/ui/dialog'
import { ShortcutsDialog } from '../shortcuts/ShortcutsDialog'
import { useGlobalShortcuts } from '../shortcuts/useGlobalShortcuts'
import { Sidebar } from './Sidebar'

export interface LayoutContext {
  openMenu: () => void
}

/** Where to go after signing in. Only same-app paths, never another origin. */
export function safeNext(next: string | null | undefined): string {
  return next && next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/login') && !next.startsWith('/register') ? next : '/'
}

function Shell() {
  const [menuOpen, setMenuOpen] = useState(false)
  const location = useLocation()
  const openMenu = useCallback(() => setMenuOpen(true), [])
  useGlobalShortcuts({ openMenu })

  useEffect(() => setMenuOpen(false), [location.pathname])

  return (
    <div className="flex h-dvh bg-background text-foreground">
      <div className="hidden md:flex">
        <Sidebar />
      </div>
      {/* On narrow screens the sidebar is a modal drawer: focus is trapped inside and returns to the menu button. */}
      <Dialog open={menuOpen} onOpenChange={setMenuOpen}>
        <DrawerContent label="Menu" returnFocusTo={() => document.querySelector<HTMLElement>('main [data-menu-button]')}>
          <Sidebar onClose={() => setMenuOpen(false)} />
        </DrawerContent>
      </Dialog>
      <main className="flex min-w-0 flex-1 flex-col bg-surface">
        <Outlet context={{ openMenu } satisfies LayoutContext} />
      </main>
      <ShortcutsDialog />
    </div>
  )
}

/** Signed-in area. Signed out, or the session expired, goes to the sign-in screen and back. */
export function AppLayout() {
  const me = useCurrentUser()
  const location = useLocation()

  if (me.error instanceof ApiError && me.error.status === 401) {
    const next = `${location.pathname}${location.search}`
    return <Navigate to={next === '/' ? '/login' : `/login?next=${encodeURIComponent(next)}`} replace />
  }
  if (!me.data) {
    return (
      <div className="flex h-dvh flex-col items-center justify-center gap-3 bg-background text-sm text-muted-foreground" role="status">
        <Logo className="size-10 rounded-xl" size={22} />
        {me.isError ? (
          <>
            <span role="alert">Couldn’t reach the server.</span>
            <Button variant="outline" className="h-11" onClick={() => void me.refetch()}>
              Try again
            </Button>
          </>
        ) : (
          'Loading…'
        )}
      </div>
    )
  }
  return <Shell />
}
