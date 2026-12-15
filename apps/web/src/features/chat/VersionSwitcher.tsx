import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useState } from 'react'
import type { Message } from '@/api/types'
import { toastError } from '@/stores/toast'
import { useChatActions } from './useChatActions'

/**
 * ‹ 2 / 3 › between versions of a message (siblings with the same parent). Picking one makes
 * its branch the active thread on the server.
 */
export function VersionSwitcher({
  conversationId,
  message,
  kind,
  disabled,
}: {
  conversationId: string
  message: Message
  kind: 'message' | 'answer'
  disabled: boolean
}) {
  const { switchVersion } = useChatActions()
  const [busy, setBusy] = useState(false)
  const { ids, index } = message.siblings
  if (ids.length < 2) return null
  const noun = kind === 'answer' ? 'answer version' : 'version'

  async function go(to: number) {
    const target = ids[to]
    if (!target) return
    setBusy(true)
    try {
      await switchVersion(conversationId, target)
    } catch {
      toastError('Couldn’t switch version. Try again.')
    } finally {
      setBusy(false)
    }
  }

  const button = 'flex size-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-40 sm:size-8'
  return (
    <span className="flex items-center text-xs text-muted-foreground" role="group" aria-label={kind === 'answer' ? 'Answer versions' : 'Message versions'}>
      <button type="button" className={button} aria-label={`Previous ${noun}`} disabled={disabled || busy || index === 0} onClick={() => void go(index - 1)}>
        <ChevronLeft className="size-4" aria-hidden />
      </button>
      <span data-testid={kind === 'answer' ? 'answer-versions' : 'message-versions'} className="min-w-9 text-center tabular-nums">
        <span className="sr-only">
          Version {index + 1} of {ids.length}
        </span>
        <span aria-hidden>
          {index + 1} / {ids.length}
        </span>
      </span>
      <button type="button" className={button} aria-label={`Next ${noun}`} disabled={disabled || busy || index === ids.length - 1} onClick={() => void go(index + 1)}>
        <ChevronRight className="size-4" aria-hidden />
      </button>
    </span>
  )
}
