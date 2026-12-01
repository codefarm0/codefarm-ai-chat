import { Plus, X } from 'lucide-react'
import { Link, NavLink } from 'react-router'
import { useConversations, useCurrentUser } from '@/api/queries'
import { Logo } from '@/components/Logo'
import { ThemeToggle } from '@/components/ThemeToggle'
import { cn } from '@/lib/utils'
import { groupConversations } from './groupConversations'
import { RuntimeStatus } from './RuntimeStatus'

function initials(name: string) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('')
}

export function Sidebar({ onClose }: { onClose?: () => void }) {
  const conversations = useConversations()
  const me = useCurrentUser()
  const groups = groupConversations(conversations.data?.items ?? [])

  return (
    <nav aria-label="Conversations" className="flex h-full w-[280px] flex-col gap-4 border-r border-border bg-sidebar px-3 py-4">
      <div className="flex items-center justify-between px-1.5">
        <Link to="/" className="flex items-center gap-2.5 rounded-lg text-foreground" onClick={onClose}>
          <Logo className="size-8 rounded-[9px]" />
          <span className="font-display text-[17px] font-semibold tracking-tight">Codefarm AI</span>
        </Link>
        {onClose && (
          <button
            type="button"
            aria-label="Close menu"
            onClick={onClose}
            className="flex size-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted"
          >
            <X className="size-5" aria-hidden />
          </button>
        )}
      </div>

      <Link
        to="/"
        onClick={onClose}
        className="flex h-11 items-center gap-2 rounded-xl bg-primary px-3.5 text-sm font-semibold text-primary-foreground hover:bg-primary-hover"
      >
        <Plus className="size-[18px]" aria-hidden />
        New chat
      </Link>

      <div className="-mx-1 flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-1" data-testid="conversation-list">
        {conversations.isLoading && <p className="px-2.5 text-sm text-muted-foreground">Loading chats…</p>}
        {conversations.isError && (
          <p role="alert" className="px-2.5 text-sm text-danger-foreground">
            Couldn’t load chats.
          </p>
        )}
        {conversations.data && conversations.data.items.length === 0 && (
          <p className="px-2.5 text-sm text-muted-foreground">No chats yet.</p>
        )}
        {groups.map((group) => (
          <section key={group.label} aria-labelledby={`group-${group.label}`} className="flex flex-col gap-0.5">
            <h2 id={`group-${group.label}`} className="px-2.5 pb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
              {group.label}
            </h2>
            <ul className="flex flex-col gap-0.5">
              {group.items.map((c) => (
                <li key={c.id}>
                  <NavLink
                    to={`/c/${c.id}`}
                    onClick={onClose}
                    className={({ isActive }) =>
                      cn(
                        'flex h-11 items-center rounded-[10px] px-2.5 text-sm text-foreground hover:bg-surface',
                        isActive && 'bg-accent font-semibold text-accent-foreground hover:bg-accent',
                      )
                    }
                  >
                    <span className="min-w-0 flex-1 truncate">{c.title}</span>
                  </NavLink>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      <div className="flex flex-col gap-2.5 border-t border-border pt-3">
        <div className="px-2.5">
          <RuntimeStatus />
        </div>
        <div className="flex items-center gap-2.5 px-1.5">
          <span
            aria-hidden
            className="flex size-8 shrink-0 items-center justify-center rounded-full bg-accent text-[13px] font-semibold text-accent-foreground"
          >
            {me.data ? initials(me.data.displayName) : ''}
          </span>
          <span className="min-w-0 flex-1 truncate text-sm font-medium" data-testid="current-user">
            {me.data?.displayName ?? (me.isError ? 'Not signed in' : '…')}
          </span>
          <ThemeToggle />
        </div>
      </div>
    </nav>
  )
}
