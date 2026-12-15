import { Layers } from 'lucide-react'
import { useGenerationDetails } from '@/api/queries'
import type { Message } from '@/api/types'
import { Dialog, SheetContent } from '@/components/ui/dialog'
import { useMediaQuery } from '@/lib/useMediaQuery'
import { cn } from '@/lib/utils'
import { compactTokens, compactWindow, promptTokens } from './describe'
import { InspectorPanel } from './InspectorPanel'
import { useInspector } from './store'

/** Enough room for the sidebar, the chat and the panel side by side. */
const WIDE = '(min-width: 1280px)'

/** Beside the chat on wide screens, and a modal panel over it on narrow ones. */
export function Inspector({ messages }: { messages: Message[] }) {
  const messageId = useInspector((s) => s.messageId)
  const close = useInspector((s) => s.close)
  const wide = useMediaQuery(WIDE)
  const message = messages.find((m) => m.id === messageId)
  if (!message) return null

  const opener = () => document.querySelector<HTMLElement>(`[data-inspect="${message.id}"]`)
  if (wide) {
    const onClose = () => {
      opener()?.focus()
      close()
    }
    return (
      <aside
        aria-label="Under the hood"
        className="w-[380px] shrink-0"
        onKeyDown={(e) => {
          if (e.key !== 'Escape' || e.defaultPrevented) return
          e.stopPropagation()
          onClose()
        }}
      >
        <InspectorPanel key={message.id} message={message} onClose={onClose} />
      </aside>
    )
  }
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <SheetContent
        label="Under the hood"
        onCloseAutoFocus={(e) => {
          e.preventDefault()
          opener()?.focus()
        }}
      >
        <InspectorPanel key={message.id} message={message} onClose={close} />
      </SheetContent>
    </Dialog>
  )
}

/** Header button for the latest answer: how full the context window was. */
export function ContextButton({ message }: { message: Message }) {
  const g = useGenerationDetails(message.generationId).data
  const open = useInspector((s) => s.messageId === message.id)
  const toggle = useInspector((s) => s.toggle)
  const used = g ? promptTokens(g) : null
  if (!g?.contextManifest || used === null) return null
  const size = `${compactTokens(used)} / ${compactWindow(g.contextManifest.contextWindow)}`
  return (
    <button
      type="button"
      aria-pressed={open}
      aria-label={`Under the hood, ${size} tokens`}
      title="Under the hood"
      onClick={() => toggle(message.id)}
      data-testid="context-button"
      className={cn(
        'flex h-10 shrink-0 items-center gap-2 rounded-[10px] border px-3 text-[13px] font-medium whitespace-nowrap',
        open ? 'border-primary bg-accent text-accent-foreground' : 'border-border text-foreground hover:bg-muted',
      )}
    >
      <Layers className="size-4" aria-hidden />
      {size}
    </button>
  )
}
