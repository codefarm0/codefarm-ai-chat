import { ArchiveRestore, Menu } from 'lucide-react'
import { Link, useOutletContext } from 'react-router'
import { useConversations } from '@/api/queries'
import { Button } from '@/components/ui/button'
import { toast, toastError } from '@/stores/toast'
import type { LayoutContext } from '../layout/AppLayout'
import { ConversationMenu } from './ConversationMenu'
import { useConversationActions } from './useConversationActions'

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })

export function ArchivedPage() {
  const { openMenu } = useOutletContext<LayoutContext>()
  const archived = useConversations('archived')
  const { restore } = useConversationActions()

  return (
    <>
      <header className="flex min-h-16 items-center gap-2 border-b border-border-subtle px-2 py-2.5 md:px-6">
        <button type="button" aria-label="Open menu" data-menu-button onClick={openMenu} className="flex size-11 items-center justify-center rounded-[10px] hover:bg-muted md:hidden">
          <Menu className="size-5" aria-hidden />
        </button>
        <h1 className="flex-1 font-display text-base font-semibold md:text-lg">Archived chats</h1>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-[760px] flex-col gap-4 px-4 py-6 sm:px-6">
          <p className="text-sm text-muted-foreground">Archived chats are kept but hidden from the sidebar. Search still finds them.</p>
          {archived.isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
          {archived.isError && (
            <p role="alert" className="text-sm text-danger-foreground">
              Couldn’t load archived chats.
            </p>
          )}
          {archived.data?.items.length === 0 && (
            <div className="flex flex-col items-center gap-2 rounded-[var(--radius-card)] border border-dashed border-border p-8 text-center">
              <p className="font-medium">No archived chats</p>
              <p className="text-sm text-muted-foreground">Archive a chat from its menu to tidy the sidebar.</p>
              <Link to="/" className="text-sm font-medium text-primary underline">
                Back to chat
              </Link>
            </div>
          )}
          {archived.data && archived.data.items.length > 0 && (
            <ul className="flex flex-col divide-y divide-border-subtle rounded-[var(--radius-card)] border border-border-subtle" data-testid="archived-list">
              {archived.data.items.map((c) => (
                <li key={c.id} className="flex items-center gap-2 py-1.5 pr-1.5 pl-4">
                  <Link to={`/c/${c.id}`} className="flex min-h-11 min-w-0 flex-1 flex-col justify-center">
                    <span className="truncate text-sm font-medium">{c.title}</span>
                    <span className="text-xs text-muted-foreground">Last active {dateFormat.format(new Date(c.updatedAt))}</span>
                  </Link>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-11 sm:h-9"
                    aria-label={`Restore ${c.title}`}
                    onClick={() =>
                      void restore(c.id).then(
                        () => toast('Chat restored'),
                        () => toastError('Couldn’t restore this chat.'),
                      )
                    }
                  >
                    <ArchiveRestore aria-hidden />
                    <span className="hidden sm:inline">Restore</span>
                  </Button>
                  <ConversationMenu conversation={c} />
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </>
  )
}
