import { Archive, FileText, Folder, GraduationCap, Keyboard, LogOut, Plus, SlidersHorizontal, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { Link, NavLink } from 'react-router'
import { useConversations, useCurrentUser, useProjects } from '@/api/queries'
import { Logo } from '@/components/Logo'
import { ThemeToggle } from '@/components/ThemeToggle'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { useSignOut } from '../auth/useSignOut'
import { ConversationMenu } from '../conversations/ConversationMenu'
import { LoadMore } from '../conversations/LoadMore'
import { ProjectDialog } from '../projects/ProjectDialog'
import { ariaKeys, isMac } from '../shortcuts/shortcuts'
import { useShortcutsStore } from '../shortcuts/store'
import { groupConversations } from './groupConversations'
import { RuntimeStatus } from './RuntimeStatus'
import { SearchInput, SearchResults } from './SidebarSearch'

export function initials(name: string) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('')
}

function UserMenu({ onClose }: { onClose?: () => void }) {
  const me = useCurrentUser()
  const signOut = useSignOut()
  const showHelp = useShortcutsStore((s) => s.setHelpOpen)
  const name = me.data?.displayName ?? (me.isError ? 'Not signed in' : '…')
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Account: ${name}`}
        className="flex h-12 min-w-0 flex-1 items-center gap-2.5 rounded-xl px-1.5 text-left hover:bg-surface data-[state=open]:bg-surface"
      >
        <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-full bg-accent text-[13px] font-semibold text-accent-foreground">
          {me.data ? initials(me.data.displayName) : ''}
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm font-medium" data-testid="current-user">
            {name}
          </span>
          {me.data && <span className="truncate text-xs text-muted-foreground">{me.data.email}</span>}
        </span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="top" className="w-[240px]">
        <DropdownMenuLabel>Account</DropdownMenuLabel>
        <DropdownMenuItem asChild>
          <Link to="/settings/profile" onClick={onClose}>
            <SlidersHorizontal aria-hidden />
            Settings and memory
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link to="/archived" onClick={onClose}>
            <Archive aria-hidden />
            Archived chats
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => showHelp(true)}>
          <Keyboard aria-hidden />
          Keyboard shortcuts
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void signOut()}>
          <LogOut aria-hidden />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

const navRow = ({ isActive }: { isActive: boolean }) =>
  cn(
    'flex h-11 shrink-0 items-center gap-2.5 rounded-[10px] px-2.5 text-sm text-foreground hover:bg-surface md:h-10',
    isActive && 'bg-accent font-semibold text-accent-foreground hover:bg-accent',
  )

function Projects({ onNavigate }: { onNavigate?: () => void }) {
  const projects = useProjects()
  const [creating, setCreating] = useState(false)
  const add = useRef<HTMLButtonElement>(null)
  return (
    <section aria-labelledby="projects-heading" className="flex flex-col gap-0.5">
      <div className="flex items-center justify-between pl-2.5">
        <h2 id="projects-heading" className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          Projects
        </h2>
        <button ref={add} type="button" aria-label="New project" onClick={() => setCreating(true)} className="flex size-11 items-center justify-center rounded-md text-muted-foreground hover:bg-surface hover:text-foreground md:size-8">
          <Plus className="size-4" aria-hidden />
        </button>
      </div>
      {projects.isError && (
        <p role="alert" className="px-2.5 text-sm text-danger-foreground">
          Couldn’t load projects.
        </p>
      )}
      <ul className="flex flex-col gap-0.5">
        {projects.data?.map((p) => (
          <li key={p.id}>
            <NavLink to={`/projects/${p.id}`} onClick={onNavigate} className={navRow}>
              <Folder className="size-[18px] shrink-0" aria-hidden />
              <span className="min-w-0 flex-1 truncate">{p.name}</span>
            </NavLink>
          </li>
        ))}
      </ul>
      {creating && <ProjectDialog onClose={() => setCreating(false)} returnFocus={() => add.current?.focus()} />}
    </section>
  )
}

export function Sidebar({ onClose }: { onClose?: () => void }) {
  const conversations = useConversations()
  const [query, setQuery] = useState('')
  const groups = groupConversations(conversations.data ?? [])
  const mac = isMac()
  const searching = query.trim().length > 0

  return (
    <nav aria-label="Conversations" className="flex h-full w-[280px] max-w-[85vw] flex-col gap-4 border-r border-border bg-sidebar px-3 py-4">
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
        aria-keyshortcuts={ariaKeys('newChat', mac)}
        className="flex h-11 items-center justify-between gap-2 rounded-xl bg-primary px-3.5 text-sm font-semibold text-primary-foreground hover:bg-primary-hover"
      >
        <span className="flex items-center gap-2">
          <Plus className="size-[18px]" aria-hidden />
          New chat
        </span>
        <kbd aria-hidden className="hidden font-sans text-xs font-medium opacity-85 md:inline">
          {mac ? '⌘ K' : 'Ctrl K'}
        </kbd>
      </Link>

      <SearchInput value={query} onChange={setQuery} />

      <div className="-mx-1 flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-1" data-testid="conversation-list">
        {searching ? (
          <SearchResults query={query} onNavigate={onClose} />
        ) : (
          <>
            <div className="flex flex-col gap-0.5">
              <NavLink to="/assistants" onClick={onClose} className={navRow}>
                <GraduationCap className="size-[18px]" aria-hidden />
                Assistants
              </NavLink>
              <NavLink to="/documents" onClick={onClose} className={navRow}>
                <FileText className="size-[18px]" aria-hidden />
                Documents
              </NavLink>
            </div>
            <Projects onNavigate={onClose} />
            {conversations.isLoading && <p className="px-2.5 text-sm text-muted-foreground">Loading chats…</p>}
            {conversations.isError && !conversations.data && (
              <p role="alert" className="px-2.5 text-sm text-danger-foreground">
                Couldn’t load chats.
              </p>
            )}
            {conversations.data?.length === 0 && <p className="px-2.5 text-sm text-muted-foreground">No chats yet.</p>}
            {groups.map((group) => (
              <section key={group.label} aria-labelledby={`group-${group.label}`} className="flex flex-col gap-0.5">
                <h2 id={`group-${group.label}`} className="px-2.5 pb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                  {group.label}
                </h2>
                <ul className="flex flex-col gap-0.5">
                  {group.items.map((c) => (
                    <li key={c.id} className="group relative">
                      <NavLink
                        to={`/c/${c.id}`}
                        onClick={onClose}
                        className={({ isActive }) =>
                          cn(
                            'flex h-11 items-center rounded-[10px] pr-11 pl-2.5 text-sm text-foreground hover:bg-surface',
                            isActive && 'bg-accent font-semibold text-accent-foreground hover:bg-accent',
                          )
                        }
                      >
                        <span className="min-w-0 flex-1 truncate">{c.title}</span>
                      </NavLink>
                      <ConversationMenu
                        conversation={c}
                        className="absolute top-0 right-0 md:opacity-0 md:group-focus-within:opacity-100 md:group-hover:opacity-100 md:data-[state=open]:opacity-100"
                      />
                    </li>
                  ))}
                </ul>
              </section>
            ))}
            <LoadMore query={conversations} />
          </>
        )}
      </div>

      <div className="flex flex-col gap-2 border-t border-border pt-3">
        <div className="px-2.5">
          <RuntimeStatus />
        </div>
        <div className="flex items-center gap-1">
          <UserMenu onClose={onClose} />
          <ThemeToggle />
        </div>
      </div>
    </nav>
  )
}
