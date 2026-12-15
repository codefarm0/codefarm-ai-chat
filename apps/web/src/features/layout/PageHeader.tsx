import { Menu } from 'lucide-react'
import type { ReactNode } from 'react'
import { useOutletContext } from 'react-router'
import type { LayoutContext } from './AppLayout'

/** Header of the pages that aren't a chat. The menu button opens the drawer on phones. */
export function PageHeader({ children }: { children: ReactNode }) {
  const { openMenu } = useOutletContext<LayoutContext>()
  return (
    <header className="flex min-h-16 items-center gap-2 border-b border-border-subtle px-2 py-2.5 md:px-6">
      <button type="button" aria-label="Open menu" data-menu-button onClick={openMenu} className="flex size-11 shrink-0 items-center justify-center rounded-[10px] hover:bg-muted md:hidden">
        <Menu className="size-5" aria-hidden />
      </button>
      {children}
    </header>
  )
}
