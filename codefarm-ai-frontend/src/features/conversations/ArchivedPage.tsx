import { ArchiveRestore } from 'lucide-react'
import { Link } from 'react-router'
import { useConversations } from '@/api/queries'
import { Button } from '@/components/ui/button'
import { toast, toastError } from '@/stores/toast'
import { PageHeader } from '../layout/PageHeader'
import { ConversationMenu } from './ConversationMenu'
import { LoadMore } from './LoadMore'
import { useConversationActions } from './useConversationActions'

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })

export function ArchivedPage() {
  const archived = useConversations('archived')
  const { restore } = useConversationActions()

  return (
    <>
      <PageHeader>
        <h1 className="flex-1 font-display text-base font-semibold md:text-lg">Archived chats</h1>
      </PageHeader>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-[760px] flex-col gap-4 px-4 py-6 sm:px-6">
          <p className="text-sm text-muted-foreground">Archived chats are kept but hidden from the sidebar. Search still finds them.</p>
          {archived.isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
          {archived.isError && !archived.data && (
            <p role="alert" className="text-sm text-danger-foreground">
              Couldn’t load archived chats.
            </p>
          )}
          {archived.data?.length === 0 && (
            <div className="flex flex-col items-center gap-2 rounded-[var(--radius-card)] border border-dashed border-border p-8 text-center">
              <p className="font-medium">No archived chats</p>
              <p className="text-sm text-muted-foreground">Archive a chat from its menu to tidy the sidebar.</p>
              <Link to="/" className="text-sm font-medium text-primary underline">
                Back to chat
              </Link>
            </div>
          )}
          {archived.data && archived.data.length > 0 && (
            <ul className="flex flex-col divide-y divide-border-subtle rounded-[var(--radius-card)] border border-border-subtle" data-testid="archived-list">
              {archived.data.map((c) => (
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
          <LoadMore query={archived} />
        </div>
      </div>
    </>
  )
}
