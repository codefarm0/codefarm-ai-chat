import { Cpu, Menu, SquarePen } from 'lucide-react'
import { useEffect } from 'react'
import { Link, useOutletContext, useParams } from 'react-router'
import { ApiError } from '@/api/client'
import { useConversation, useModels, useThread } from '@/api/queries'
import { Logo } from '@/components/Logo'
import { NEW_CHAT, useComposerStore } from '@/stores/composer'
import { useStreamStore } from '@/stores/streams'
import type { LayoutContext } from '../layout/AppLayout'
import { Composer } from './Composer'
import { MessageList } from './MessageList'
import { useChatActions } from './useChatActions'
import { isActive } from './useAnswer'

const STARTERS = [
  { title: 'Explain it step by step', body: 'How does the Spring AI tool-calling loop work?' },
  { title: 'Review my code', body: 'Paste a Java class and get feedback on design and bugs.' },
  { title: 'Quiz me', body: 'Five questions on pgvector indexes, with explanations.' },
  { title: 'Compare two options', body: 'When should I pick WebFlux over virtual threads?' },
]

function ModelChip({ modelId }: { modelId: string | undefined }) {
  const models = useModels()
  const model = models.data?.find((m) => m.id === modelId) ?? models.data?.find((m) => m.isDefault)
  if (!model) return null
  // Display only in F1. The picker arrives with F2.
  return (
    <span className="flex h-10 items-center gap-2 rounded-[10px] border border-border px-3 text-sm font-medium" data-testid="model-chip">
      <Cpu className="size-4 text-primary" aria-hidden />
      {model.runtimeModel}
      <span className="text-xs font-normal text-muted-foreground">{Math.round(model.contextWindow / 1024)}K</span>
    </span>
  )
}

function Header({ title, modelId }: { title?: string; modelId?: string }) {
  const { openMenu } = useOutletContext<LayoutContext>()
  return (
    <header className="flex min-h-16 items-center gap-2 border-b border-border-subtle px-2 py-2.5 md:px-6">
      <button
        type="button"
        aria-label="Open menu"
        onClick={openMenu}
        className="flex size-11 items-center justify-center rounded-[10px] hover:bg-muted md:hidden"
      >
        <Menu className="size-5" aria-hidden />
      </button>
      <div className="hidden md:block">
        <ModelChip modelId={modelId} />
      </div>
      <h1 className="min-w-0 flex-1 truncate text-center font-display text-base font-semibold md:pr-[140px]">{title}</h1>
      <Link to="/" aria-label="New chat" className="flex size-11 items-center justify-center rounded-[10px] hover:bg-muted md:hidden">
        <SquarePen className="size-5" aria-hidden />
      </Link>
    </header>
  )
}

function Welcome({ onSend, sending }: { onSend: (text: string) => void; sending: boolean }) {
  const setDraft = useComposerStore((s) => s.setDraft)
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pt-8 pb-12 sm:px-6">
      {/* m-auto centres when there is room and scrolls from the top when there isn't */}
      <div className="m-auto flex w-full max-w-[760px] flex-col gap-7">
        <div className="flex flex-col items-center gap-2.5 text-center">
          <Logo className="size-12 rounded-[14px]" size={26} />
          <h2 className="font-display text-[28px] font-semibold tracking-tight sm:text-[34px]">What are you learning today?</h2>
          <p className="text-[15px] text-muted-foreground">Ask anything about Spring, system design or your own code.</p>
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
              onClick={() => setDraft(NEW_CHAT, s.body)}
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

export function ChatPage() {
  const { conversationId } = useParams()
  const conversation = useConversation(conversationId)
  const thread = useThread(conversationId)
  const { send, stop, follow } = useChatActions()
  const pending = useComposerStore((s) => (conversationId ? s.pending[conversationId] : undefined))
  const creating = useComposerStore((s) => s.pending[NEW_CHAT] !== undefined)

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

  const onSend = (text: string) => {
    if (!conversationId) useComposerStore.getState().setPending(NEW_CHAT, text)
    void send(conversationId, text).finally(() => useComposerStore.getState().setPending(NEW_CHAT, undefined))
  }
  const onStop = () => {
    if (last?.generationId) void stop(last.generationId)
  }

  if (!conversationId) {
    return (
      <>
        <Header />
        <Welcome onSend={onSend} sending={creating} />
      </>
    )
  }

  const notFound = thread.error instanceof ApiError && thread.error.status === 404
  return (
    <>
      <Header title={conversation.data?.title} modelId={conversation.data?.defaultModelId} />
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
        <MessageList conversationId={conversationId} messages={messages} pendingText={pending} />
      )}
      {!notFound && (
        <div className="mx-auto w-full max-w-[808px] px-3 pt-3 pb-4 sm:px-6 sm:pb-5">
          <Composer
            draftKey={conversationId}
            busy={!!lastActive}
            sending={pending !== undefined}
            onSend={onSend}
            onStop={onStop}
          />
        </div>
      )}
    </>
  )
}
