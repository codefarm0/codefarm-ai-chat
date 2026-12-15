import { useQueryClient } from '@tanstack/react-query'
import { Copy, Pencil, Plus, Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { deleteAssistant } from '@/api/mutations'
import { queryKeys, useAssistants, useModels } from '@/api/queries'
import type { Assistant } from '@/api/types'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { FormError } from '@/components/Field'
import { Button, buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useComposerStore } from '@/stores/composer'
import { toast } from '@/stores/toast'
import { toolName } from '../chat/tools'
import { PageHeader } from '../layout/PageHeader'
import { assistantIcon } from './icon'

const iconLink = 'flex size-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground'

function AssistantCard({ assistant: a, onDelete }: { assistant: Assistant; onDelete?: (opener: HTMLElement) => void }) {
  const navigate = useNavigate()
  const setNewChat = useComposerStore((s) => s.setNewChat)
  const models = useModels()
  const Icon = assistantIcon(a)
  const model = models.data?.find((m) => m.id === a.defaultModelId)?.displayName
  return (
    <li className="flex flex-col gap-3 rounded-[14px] border border-border-subtle p-4" data-testid="assistant-card">
      <div className="flex items-start gap-3">
        <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-accent text-accent-foreground">
          <Icon className="size-[18px]" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="font-semibold [overflow-wrap:anywhere]">{a.name}</h3>
          {a.description && <p className="text-sm leading-normal text-muted-foreground [overflow-wrap:anywhere]">{a.description}</p>}
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        {model ?? 'Your default model'} · {a.allowedTools.length > 0 ? a.allowedTools.map(toolName).join(', ') : 'No tools'}
      </p>
      <div className="mt-auto flex items-center gap-1">
        <Button
          variant="soft"
          className="mr-auto h-11"
          aria-label={`Start a chat with ${a.name}`}
          onClick={() => {
            setNewChat({ assistantId: a.id, modelId: undefined })
            void navigate('/')
          }}
        >
          Start a chat
        </Button>
        {!a.builtIn && (
          <Link to={`/assistants/${a.id}`} aria-label={`Edit ${a.name}`} title="Edit" className={iconLink}>
            <Pencil className="size-4" aria-hidden />
          </Link>
        )}
        <Link to={`/assistants/new?from=${a.id}`} aria-label={`Duplicate ${a.name}`} title="Duplicate" className={iconLink}>
          <Copy className="size-4" aria-hidden />
        </Link>
        {onDelete && (
          <button type="button" aria-label={`Delete ${a.name}`} title="Delete" className={iconLink} onClick={(e) => onDelete(e.currentTarget)}>
            <Trash2 className="size-4" aria-hidden />
          </button>
        )}
      </div>
    </li>
  )
}

export function AssistantsPage() {
  const queryClient = useQueryClient()
  const assistants = useAssistants()
  const [deleting, setDeleting] = useState<Assistant | null>(null)
  const opener = useRef<HTMLElement | null>(null)
  const create = useRef<HTMLAnchorElement>(null)
  const builtIn = assistants.data?.filter((a) => a.builtIn) ?? []
  const own = assistants.data?.filter((a) => !a.builtIn) ?? []

  async function remove(a: Assistant) {
    await deleteAssistant(a.id)
    const { newChat, setNewChat } = useComposerStore.getState()
    if (newChat.assistantId === a.id) setNewChat({ assistantId: undefined })
    // Its chats fall back to the general assistant.
    void queryClient.invalidateQueries({ queryKey: queryKeys.allConversations })
    void queryClient.invalidateQueries({ queryKey: ['conversation'] })
    await queryClient.invalidateQueries({ queryKey: queryKeys.assistants })
    toast('Assistant deleted')
  }

  return (
    <>
      <PageHeader>
        <h1 className="flex-1 font-display text-base font-semibold md:text-lg">Assistants</h1>
        <Link ref={create} to="/assistants/new" className={cn(buttonVariants(), 'h-11')}>
          <Plus aria-hidden />
          New assistant
        </Link>
      </PageHeader>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-[860px] flex-col gap-7 px-4 py-6 pb-20 sm:px-6">
          <p className="text-sm text-muted-foreground">An assistant is a set of instructions with its own model and tools. Pick one when you start a chat, or change it at the top of any chat.</p>
          {assistants.isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
          {assistants.isError && <FormError message="Couldn’t load the assistants." />}
          {assistants.data && (
            <>
              <section aria-labelledby="own-assistants" className="flex flex-col gap-3">
                <h2 id="own-assistants" className="text-[17px] font-semibold">
                  Your assistants
                </h2>
                {own.length === 0 ? (
                  <p className="text-sm text-muted-foreground">None yet. Create one, or duplicate a built-in assistant and change it.</p>
                ) : (
                  <ul className="grid gap-3 sm:grid-cols-2">
                    {own.map((a) => (
                      <AssistantCard
                        key={a.id}
                        assistant={a}
                        onDelete={(el) => {
                          opener.current = el
                          setDeleting(a)
                        }}
                      />
                    ))}
                  </ul>
                )}
              </section>
              <section aria-labelledby="built-in-assistants" className="flex flex-col gap-3">
                <h2 id="built-in-assistants" className="text-[17px] font-semibold">
                  Built in
                </h2>
                <ul className="grid gap-3 sm:grid-cols-2">
                  {builtIn.map((a) => (
                    <AssistantCard key={a.id} assistant={a} />
                  ))}
                </ul>
              </section>
            </>
          )}
        </div>
      </div>
      {deleting && (
        <ConfirmDialog
          title={`Delete ${deleting.name}?`}
          description="Chats that used it stay, and continue with the general assistant. This can’t be undone."
          confirmLabel="Delete"
          busyLabel="Deleting…"
          failure="Couldn’t delete the assistant. Try again."
          onConfirm={() => remove(deleting)}
          onClose={() => setDeleting(null)}
          returnFocus={() => (opener.current?.isConnected ? opener.current : create.current)?.focus()}
        />
      )}
    </>
  )
}
