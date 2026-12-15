import { useEffect, useLayoutEffect, useRef } from 'react'
import type { Message } from '@/api/types'
import type { PendingMessage } from '@/stores/composer'
import { AssistantMessage } from './AssistantMessage'
import { messageAttachments, messageText, UserMessage } from './UserMessage'

const STICK_PX = 80

/**
 * The thread. Follows new content while the reader is at the bottom, and leaves the scroll
 * position alone once they scroll up to read.
 */
export function MessageList({
  conversationId,
  messages,
  pending,
  locked = false,
}: {
  conversationId: string
  messages: Message[]
  pending?: PendingMessage
  /** An answer is being generated: editing, regenerating and switching versions wait. */
  locked?: boolean
}) {
  const scroller = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const stuck = useRef(true)

  // A new conversation, or a new message from the user: jump to the bottom.
  useLayoutEffect(() => {
    stuck.current = true
    const el = scroller.current
    if (el) el.scrollTop = el.scrollHeight
  }, [conversationId, pending, messages.length])

  useEffect(() => {
    const el = scroller.current
    const inner = content.current
    if (!el || !inner) return
    const observer = new ResizeObserver(() => {
      if (stuck.current) el.scrollTop = el.scrollHeight
    })
    observer.observe(inner)
    return () => observer.disconnect()
  }, [])

  return (
    <div
      ref={scroller}
      className="min-h-0 flex-1 overflow-y-auto"
      onScroll={(e) => {
        const el = e.currentTarget
        stuck.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_PX
      }}
      data-testid="message-list"
    >
      <div ref={content} className="mx-auto flex w-full max-w-[760px] flex-col gap-7 px-4 pt-8 pb-4 sm:px-6">
        {messages.map((m) =>
          m.role === 'user' ? (
            <UserMessage key={m.id} text={messageText(m)} attachments={messageAttachments(m)} message={m} conversationId={conversationId} locked={locked || !!pending} />
          ) : m.role === 'assistant' ? (
            <AssistantMessage key={m.id} message={m} conversationId={conversationId} locked={locked || !!pending} />
          ) : null,
        )}
        {pending && <UserMessage text={pending.text} attachments={pending.attachments} sending />}
      </div>
    </div>
  )
}
