import { useEffect, useState } from 'react'
import { Outlet, useLocation } from 'react-router'
import { Sidebar } from './Sidebar'

export interface LayoutContext {
  openMenu: () => void
}

/** Sidebar beside the page on wide screens; a drawer behind the menu button on narrow ones. */
export function AppLayout() {
  const [menuOpen, setMenuOpen] = useState(false)
  const location = useLocation()

  useEffect(() => setMenuOpen(false), [location.pathname])

  useEffect(() => {
    if (!menuOpen) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMenuOpen(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [menuOpen])

  return (
    <div className="flex h-dvh bg-background text-foreground">
      <div className="hidden md:flex">
        <Sidebar />
      </div>
      {menuOpen && (
        <div className="fixed inset-0 z-40 md:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <button
            type="button"
            aria-label="Close menu"
            tabIndex={-1}
            className="absolute inset-0 bg-foreground/30"
            onClick={() => setMenuOpen(false)}
          />
          <div className="relative h-full w-fit">
            <Sidebar onClose={() => setMenuOpen(false)} />
          </div>
        </div>
      )}
      <main className="flex min-w-0 flex-1 flex-col bg-surface">
        <Outlet context={{ openMenu: () => setMenuOpen(true) } satisfies LayoutContext} />
      </main>
    </div>
  )
}
