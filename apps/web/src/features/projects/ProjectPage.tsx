import { ArrowUp, Folder, MoreHorizontal, Pencil, Trash2 } from 'lucide-react'
import { useRef, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router'
import { useProjectConversations, useProjects } from '@/api/queries'
import type { Project } from '@/api/types'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { projectDraftKey, useComposerStore } from '@/stores/composer'
import { toast } from '@/stores/toast'
import { useChatActions } from '../chat/useChatActions'
import { ConversationMenu } from '../conversations/ConversationMenu'
import { FilesPanel } from '../documents/FilesPanel'
import { PageHeader } from '../layout/PageHeader'
import { COMPOSER_ID } from '../shortcuts/store'
import { relativeDay } from './relativeDay'
import { ProjectDialog } from './ProjectDialog'
import { useProjectActions } from './useProjectActions'

function StartChat({ project }: { project: Project }) {
  const key = projectDraftKey(project.id)
  const { send } = useChatActions()
  const text = useComposerStore((s) => s.drafts[key] ?? '')
  const error = useComposerStore((s) => s.errors[key])
  const setDraft = useComposerStore((s) => s.setDraft)
  const [sending, setSending] = useState(false)

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!text.trim() || sending) return
    setSending(true)
    void send(undefined, text.trim(), project.id).finally(() => setSending(false))
  }

  return (
    <div className="flex flex-col gap-1.5">
      <form onSubmit={submit} className="flex items-center gap-2.5 rounded-[18px] border border-border py-2.5 pr-2.5 pl-4 shadow-[0_6px_24px_color-mix(in_srgb,var(--foreground)_5%,transparent)] focus-within:border-ring">
        <input
          id={COMPOSER_ID}
          value={text}
          aria-label="New chat in this project"
          placeholder={`Start a chat in ${project.name}…`}
          onChange={(e) => setDraft(key, e.target.value)}
          className="h-11 min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-muted-foreground"
        />
        <button type="submit" aria-label="Start chat" disabled={!text.trim() || sending} className="flex size-11 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground hover:bg-primary-hover disabled:bg-border disabled:text-surface">
          <ArrowUp className="size-[18px]" aria-hidden />
        </button>
      </form>
      {error && (
        <p role="alert" className="px-4 text-[13px] text-danger-foreground">
          {error.message}
        </p>
      )}
    </div>
  )
}

function Chats({ projectId }: { projectId: string }) {
  const chats = useProjectConversations(projectId)
  return (
    <section aria-labelledby="chats-title" className="flex flex-col gap-2">
      <h2 id="chats-title" className="text-[15px] font-semibold">
        Chats
      </h2>
      {chats.isLoading && <p className="text-sm text-muted-foreground">Loading chats…</p>}
      {chats.isError && (
        <p role="alert" className="text-sm text-danger-foreground">
          Couldn’t load the chats.
        </p>
      )}
      {chats.data?.items.length === 0 && <p className="text-[13px] text-muted-foreground">No chats yet. Start one above, or move a chat here from its menu.</p>}
      <ul className="flex flex-col gap-1.5" data-testid="project-chats">
        {chats.data?.items.map((c) => (
          <li key={c.id} className="flex items-center rounded-xl border border-border-subtle hover:border-border">
            <Link to={`/c/${c.id}`} className="flex min-w-0 flex-1 flex-col gap-0.5 rounded-xl py-3 pl-3.5">
              <span className="flex items-baseline justify-between gap-3">
                <span className="truncate text-sm font-semibold">{c.title}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{relativeDay(c.updatedAt)}</span>
              </span>
              {c.preview && <span className="truncate text-[13px] text-muted-foreground">{c.preview}</span>}
            </Link>
            <ConversationMenu conversation={c} />
          </li>
        ))}
      </ul>
    </section>
  )
}

function ProjectView({ project }: { project: Project }) {
  const { remove } = useProjectActions()
  const [dialog, setDialog] = useState<'name' | 'instructions' | 'delete' | null>(null)
  const menu = useRef<HTMLButtonElement>(null)
  const editInstructions = useRef<HTMLButtonElement>(null)
  /** Set while a menu item opens a dialog, so the menu doesn't pull focus back. */
  const opening = useRef(false)
  const openFromMenu = (which: 'name' | 'delete') => {
    opening.current = true
    setDialog(which)
  }
  const backToMenu = () => (menu.current ?? document.getElementById(COMPOSER_ID))?.focus()

  return (
    <>
      <PageHeader>
        <span className="flex flex-1 items-center gap-2 text-[13px] text-muted-foreground">
          <Folder className="size-4" aria-hidden />
          Project
        </span>
        <DropdownMenu>
          <DropdownMenuTrigger ref={menu} aria-label="Project settings" className="flex size-11 items-center justify-center rounded-[10px] text-muted-foreground hover:bg-muted data-[state=open]:bg-muted">
            <MoreHorizontal className="size-[18px]" aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            onCloseAutoFocus={(e) => {
              if (opening.current) e.preventDefault()
              opening.current = false
            }}
          >
            <DropdownMenuItem onSelect={() => openFromMenu('name')}>
              <Pencil aria-hidden />
              Edit project
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="danger" onSelect={() => openFromMenu('delete')}>
              <Trash2 aria-hidden />
              Delete project
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </PageHeader>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-[1040px] flex-col gap-6 px-4 pt-6 pb-20 sm:px-8">
          <div className="flex flex-col gap-1.5">
            <h1 className="font-display text-2xl font-semibold tracking-tight [overflow-wrap:anywhere] md:text-[30px]">{project.name}</h1>
            <p className="text-[15px] text-muted-foreground">Chats in this project can search its files and follow its instructions.</p>
          </div>
          <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
            <div className="flex min-w-0 flex-col gap-5">
              <StartChat project={project} />
              <Chats projectId={project.id} />
            </div>
            <div className="flex min-w-0 flex-col gap-5">
              <FilesPanel projectId={project.id} />
              <section aria-labelledby="instructions-title" className="flex flex-col gap-2.5 rounded-2xl border border-border-subtle p-4">
                <div className="flex items-center justify-between">
                  <h2 id="instructions-title" className="text-[15px] font-semibold">
                    Instructions
                  </h2>
                  <Button ref={editInstructions} variant="outline" size="sm" className="h-11 sm:h-8" aria-label={project.instructions ? 'Edit instructions' : 'Add instructions'} onClick={() => setDialog('instructions')}>
                    {project.instructions ? 'Edit' : 'Add'}
                  </Button>
                </div>
                <p className={project.instructions ? 'text-sm leading-relaxed whitespace-pre-wrap' : 'text-[13px] text-muted-foreground'}>
                  {project.instructions || 'None yet. Use them to set versions, style or focus for every chat here.'}
                </p>
              </section>
            </div>
          </div>
        </div>
      </div>
      {(dialog === 'name' || dialog === 'instructions') && (
        <ProjectDialog project={project} focus={dialog} onClose={() => setDialog(null)} returnFocus={() => (dialog === 'instructions' ? editInstructions.current?.focus() : backToMenu())} />
      )}
      {dialog === 'delete' && (
        <ConfirmDialog
          title="Delete project?"
          description={
            <>
              <strong className="font-semibold text-foreground">{project.name}</strong> and its instructions will be deleted. Its chats are kept. Its files move to Documents, where every chat can use them.
            </>
          }
          confirmLabel="Delete project"
          busyLabel="Deleting…"
          failure="Couldn’t delete this project. Try again."
          onConfirm={async () => {
            await remove(project.id)
            toast('Project deleted. Its files are in Documents.')
          }}
          onClose={() => setDialog(null)}
          returnFocus={backToMenu}
        />
      )}
    </>
  )
}

export function ProjectPage() {
  const { projectId } = useParams()
  const projects = useProjects()
  const project = projects.data?.find((p) => p.id === projectId)
  if (project) return <ProjectView key={project.id} project={project} />
  return (
    <>
      <PageHeader>
        <span className="flex-1" />
      </PageHeader>
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-sm text-muted-foreground">
        {projects.isLoading ? (
          'Loading…'
        ) : projects.isError ? (
          <span role="alert" className="text-danger-foreground">
            Couldn’t load this project.
          </span>
        ) : (
          <>
            <h1 className="font-display text-xl font-semibold text-foreground">This project doesn’t exist</h1>
            <p>It may have been deleted.</p>
            <Link to="/" className="font-medium text-primary underline">
              Start a new chat
            </Link>
          </>
        )}
      </div>
    </>
  )
}
