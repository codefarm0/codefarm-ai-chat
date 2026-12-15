import { Archive, Folder, Menu, MessageCircleDashed, SquarePen } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, type ReactNode } from 'react'
import { Link, useOutletContext, useParams } from 'react-router'
import { ApiError } from '@/api/client'
import { assistantsQuery, useAssistants, useConversation, useProjects, useSettings, useThread } from '@/api/queries'
import type { Conversation } from '@/api/types'
import { Logo } from '@/components/Logo'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { NEW_CHAT, useComposerStore } from '@/stores/composer'
import { useStreamStore } from '@/stores/streams'
import { toast, toastError } from '@/stores/toast'
import { AssistantPicker } from '../assistants/AssistantPicker'
import { NewChatAssistants } from '../assistants/NewChatAssistants'
import { ConversationMenu } from '../conversations/ConversationMenu'
import { useConversationActions } from '../conversations/useConversationActions'
import { ContextButton, Inspector } from '../inspector/Inspector'
import { useInspector } from '../inspector/store'
import type { LayoutContext } from '../layout/AppLayout'
import { useShortcutsStore } from '../shortcuts/store'
import { WaitingBar } from './ApprovalCard'
import { Composer } from './Composer'
import { MessageList } from './MessageList'
import { ModelPicker } from './ModelPicker'
import { useChatActions } from './useChatActions'
import { isActive } from './useAnswer'

const STARTERS: Array<{ title: string; body: string; assistant?: string }> = [
  { title: 'Explain it step by step', body: 'How does the Spring AI tool-calling loop work?' },
  { title: 'Review my code', body: 'Paste a Java class and get feedback on design and bugs.' },
  { title: 'Quiz me', body: 'Five questions on pgvector indexes, with explanations.' },
  { title: 'Mock interview', body: 'Design a URL shortener, with feedback at the end.', assistant: 'Interview Coach' },
]

/**
 * Desktop: assistant and model, centred title, actions. Phone (Mobile mockup): menu, title with the
 * model as a subtitle, new chat.
 */
function Header({ title, model, mobileModel, actions }: { title?: ReactNode; model: ReactNode; mobileModel: ReactNode; actions?: ReactNode }) {
  const { openMenu } = useOutletContext<LayoutContext>()
  return (
    <header className="@container flex min-h-14 items-center gap-1.5 border-b border-border-subtle px-2 py-1.5 md:min-h-16 md:gap-2 md:px-6 md:py-2.5">
      <button type="button" aria-label="Open menu" data-menu-button onClick={openMenu} className="flex size-11 shrink-0 items-center justify-center rounded-[10px] hover:bg-muted md:hidden">
        <Menu className="size-5" aria-hidden />
      </button>
      <div className="hidden shrink-0 items-center gap-2 md:flex">{model}</div>
      <div className="flex min-w-0 flex-1 flex-col items-center">
        {title}
        <div className="flex max-w-full items-center justify-center md:hidden">{mobileModel}</div>
      </div>
      <div className="hidden shrink-0 items-center justify-end md:flex">{actions}</div>
      <Link to="/" aria-label="New chat" className="flex size-11 shrink-0 items-center justify-center rounded-[10px] hover:bg-muted md:hidden">
        <SquarePen className="size-5" aria-hidden />
      </Link>
    </header>
  )
}

function TemporaryToggle() {
  const temporary = useComposerStore((s) => s.newChat.temporary)
  const setNewChat = useComposerStore((s) => s.setNewChat)
  return (
    <button
      type="button"
      aria-pressed={temporary}
      onClick={() => setNewChat({ temporary: !temporary })}
      className={cn(
        'flex h-11 items-center gap-2 rounded-[10px] border px-3 text-sm md:h-10',
        temporary ? 'border-primary bg-accent font-medium text-accent-foreground' : 'border-border text-muted-foreground hover:bg-muted hover:text-foreground',
      )}
    >
      <MessageCircleDashed className="size-4" aria-hidden />
      Temporary chat
    </button>
  )
}

function Welcome({ onSend, sending }: { onSend: (text: string) => void; sending: boolean }) {
  const setDraft = useComposerStore((s) => s.setDraft)
  const setNewChat = useComposerStore((s) => s.setNewChat)
  const queryClient = useQueryClient()
  const temporary = useComposerStore((s) => s.newChat.temporary)
  const start = (s: (typeof STARTERS)[number]) => {
    setDraft(NEW_CHAT, s.body)
    if (!s.assistant) return
    // Waits for the list if it is still loading. Without it, the starter is just text.
    void queryClient
      .ensureQueryData(assistantsQuery)
      .then((list) => {
        const assistant = list.find((a) => a.builtIn && a.name === s.assistant)
        if (assistant) setNewChat({ assistantId: assistant.id, modelId: undefined })
      })
      .catch(() => {})
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pt-6 pb-12 sm:px-6 sm:pt-8">
      {/* m-auto centres when there is room and scrolls from the top when there isn't */}
      <div className="m-auto flex w-full max-w-[760px] flex-col gap-7">
        <div className="flex flex-col items-center gap-2.5 text-center">
          {temporary ? (
            <span className="flex size-12 items-center justify-center rounded-[14px] border-2 border-dashed border-primary text-primary">
              <MessageCircleDashed className="size-6" aria-hidden />
            </span>
          ) : (
            <Logo className="size-12 rounded-[14px]" size={26} />
          )}
          <h2 className="font-display text-[28px] font-semibold tracking-tight sm:text-[34px]">{temporary ? 'Temporary chat' : 'What are you learning today?'}</h2>
          <p className="text-[15px] text-muted-foreground">
            {temporary
              ? 'It won’t appear in your history or search, creates no memories, and is deleted 24 hours after your last message.'
              : 'Ask anything, or pick an assistant that works the way you want to learn.'}
          </p>
        </div>
        <NewChatAssistants />
        <div className="flex justify-center md:hidden">
          <TemporaryToggle />
        </div>
        <Composer
          draftKey={NEW_CHAT}
          busy={false}
          sending={sending}
          onSend={onSend}
          onStop={() => {}}
          placeholder="Ask about Spring, system design, Kubernetes, or paste code to review…"
          large
        />
        <div className="grid gap-3 sm:grid-cols-2">
          {STARTERS.map((s) => (
            <button
              key={s.title}
              type="button"
              onClick={() => start(s)}
              className="flex min-h-[76px] flex-col items-start gap-1 rounded-[14px] border border-border-subtle bg-background px-4 py-3.5 text-left hover:border-border"
            >
              <span className="text-sm font-semibold">{s.title}</span>
              <span className="text-[13px] leading-snug text-muted-foreground">{s.body}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

/** Says which project the chat belongs to, and so which files and instructions it uses. */
function ProjectLink({ projectId }: { projectId: string }) {
  const project = useProjects().data?.find((p) => p.id === projectId)
  if (!project) return null
  return (
    <Link to={`/projects/${project.id}`} className="hidden max-w-full items-center gap-1 rounded text-xs text-muted-foreground hover:text-foreground md:flex">
      <Folder className="size-3.5 shrink-0" aria-hidden />
      <span className="sr-only">Project: </span>
      <span className="truncate">{project.name}</span>
    </Link>
  )
}

function ConversationNotices({ conversation }: { conversation: Conversation }) {
  const { restore } = useConversationActions()
  if (conversation.isTemporary) {
    return (
      <p role="note" className="flex items-center justify-center gap-2 border-b border-border-subtle bg-background px-4 py-2 text-center text-[13px] text-muted-foreground" data-testid="temporary-notice">
        <MessageCircleDashed className="size-4 shrink-0" aria-hidden />
        Temporary chat: not in your history, deleted 24 hours after the last message.
      </p>
    )
  }
  if (conversation.status === 'archived') {
    return (
      <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-b border-border-subtle bg-background px-4 py-1.5 text-[13px] text-muted-foreground" data-testid="archived-notice">
        <span className="flex items-center gap-2">
          <Archive className="size-4" aria-hidden />
          This chat is archived.
        </span>
        <Button
          variant="ghost"
          size="sm"
          className="h-11 text-primary sm:h-8"
          onClick={() => void restore(conversation.id).then(() => toast('Chat restored'), () => toastError('Couldn’t restore this chat.'))}
        >
          Restore
        </Button>
      </div>
    )
  }
  return null
}

export function ChatPage() {
  const { conversationId } = useParams()
  const conversation = useConversation(conversationId)
  const thread = useThread(conversationId)
  const { send, stop, follow } = useChatActions()
  const { setModel, setAssistant } = useConversationActions()
  const pending = useComposerStore((s) => (conversationId ? s.pending[conversationId] : undefined))
  const creating = useComposerStore((s) => s.pending[NEW_CHAT] !== undefined)
  const newChat = useComposerStore((s) => s.newChat)
  const assistants = useAssistants().data
  const settings = useSettings().data
  // The same order as the server: picked here, then the assistant's, then the user's default.
  const newChatModel = newChat.modelId ?? assistants?.find((a) => a.id === newChat.assistantId)?.defaultModelId ?? settings?.defaultModelId ?? undefined
  const setNewChat = useComposerStore((s) => s.setNewChat)

  const messages = thread.data?.messages ?? []
  const last = messages[messages.length - 1]
  const lastLive = useStreamStore((s) => (last?.generationId ? s.streams[last.generationId] : undefined))
  const lastActive =
    last?.role === 'assistant' &&
    (lastLive ? isActive(lastLive.answer.status) : last.status === 'pending' || last.status === 'streaming')

  // Opening a conversation whose answer is still being generated (another tab, or a refresh):
  // follow it. The stream store resumes from its saved snapshot when there is one.
  useEffect(() => {
    if (!conversationId) return
    for (const m of thread.data?.messages ?? []) {
      if (m.role === 'assistant' && m.generationId && (m.status === 'pending' || m.status === 'streaming')) {
        follow(conversationId, m.generationId)
      }
    }
  }, [conversationId, thread.data, follow])

  // The panel belongs to one chat.
  useEffect(() => () => useInspector.getState().close(), [conversationId])

  const generationId = lastActive ? last?.generationId : undefined
  // Escape stops the answer, from anywhere on the page.
  useEffect(() => {
    if (!generationId) return
    useShortcutsStore.getState().setStop(() => void stop(generationId))
    return () => useShortcutsStore.getState().setStop(null)
  }, [generationId, stop])

  const onSend = (text: string) => {
    if (!conversationId) useComposerStore.getState().setPending(NEW_CHAT, { text, attachments: [] })
    void send(conversationId, text).finally(() => useComposerStore.getState().setPending(NEW_CHAT, undefined))
  }
  const onStop = () => {
    if (last?.generationId) void stop(last.generationId)
  }

  if (!conversationId) {
    return (
      <>
        <Header
          model={<ModelPicker value={newChatModel} onChange={(modelId) => setNewChat({ modelId })} />}
          mobileModel={<ModelPicker value={newChatModel} onChange={(modelId) => setNewChat({ modelId })} variant="subtitle" />}
          actions={<TemporaryToggle />}
        />
        <Welcome onSend={onSend} sending={creating} />
      </>
    )
  }

  const notFound = thread.error instanceof ApiError && thread.error.status === 404
  const c = conversation.data
  const changeModel = (modelId: string) => {
    void setModel(conversationId, modelId).then(
      (updated) => toast(`Next answers use ${updated.defaultModelId}`),
      () => toastError('Couldn’t change the model. Try again.'),
    )
  }
  const changeAssistant = (assistantId: string | null) => {
    void setAssistant(conversationId, assistantId).then(
      () => toast(`Next answers come from ${assistants?.find((a) => a.id === assistantId)?.name ?? 'General'}`),
      () => toastError('Couldn’t change the assistant. Try again.'),
    )
  }
  const approval = lastActive ? lastLive?.answer.pendingApproval : undefined
  const lastAnswer = messages.findLast((m) => m.role === 'assistant')
  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <Header
          title={
            <>
              <h1 className="max-w-full truncate text-center font-display text-[15px] font-semibold md:text-base">
                {c?.title}
                {c?.isTemporary && <span className="sr-only"> (temporary chat)</span>}
              </h1>
              {c?.projectId && <ProjectLink projectId={c.projectId} />}
            </>
          }
          model={
            c && (
              <>
                <AssistantPicker value={c.assistantId ?? null} onChange={changeAssistant} />
                <ModelPicker value={c.defaultModelId} onChange={changeModel} />
              </>
            )
          }
          mobileModel={
            c && (
              <>
                <AssistantPicker value={c.assistantId ?? null} onChange={changeAssistant} variant="subtitle" />
                <ModelPicker value={c.defaultModelId} onChange={changeModel} variant="subtitle" />
              </>
            )
          }
          actions={
            c && (
              <>
                {lastAnswer?.generationId && <ContextButton message={lastAnswer} />}
                <ConversationMenu conversation={c} label="More conversation actions" />
              </>
            )
          }
        />
        {c && <ConversationNotices conversation={c} />}
        {notFound ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
            <h2 className="font-display text-xl font-semibold">This chat doesn’t exist</h2>
            <p className="text-sm text-muted-foreground">It may have been deleted.</p>
            <Link to="/" className="text-sm font-medium text-primary underline">
              Start a new chat
            </Link>
          </div>
        ) : thread.isError ? (
          <div role="alert" className="m-6 rounded-xl border border-danger-border bg-danger p-4 text-sm text-danger-foreground">
            Couldn’t load this chat. {thread.error.message}
          </div>
        ) : thread.isLoading ? (
          <p className="flex-1 p-8 text-center text-sm text-muted-foreground">Loading…</p>
        ) : (
          <MessageList conversationId={conversationId} messages={messages} pending={pending} locked={!!lastActive} />
        )}
        {!notFound && (
          <div className="mx-auto w-full max-w-[808px] px-3 pt-3 pb-4 sm:px-6 sm:pb-5">
            {approval ? (
              <WaitingBar tool={approval.name} onCancel={onStop} />
            ) : (
              <Composer draftKey={conversationId} busy={!!lastActive} sending={pending !== undefined} onSend={onSend} onStop={onStop} />
            )}
          </div>
        )}
      </div>
      <Inspector messages={messages} />
    </div>
  )
}
