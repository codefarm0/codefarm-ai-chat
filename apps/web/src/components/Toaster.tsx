import { X } from 'lucide-react'
import { createPortal } from 'react-dom'
import { cn } from '@/lib/utils'
import { useToastStore } from '@/stores/toast'

/** Always mounted, so screen readers hear each notice through the live region. */
export function Toaster() {
  const toasts = useToastStore((s) => s.toasts)
  const dismiss = useToastStore((s) => s.dismiss)
  // Removed on the next tick: on touch, Radix decides whether a tap was outside the drawer only
  // at the click, and it must still find the toast in the page to leave the drawer open.
  const dismissSoon = (id: number) => setTimeout(() => dismiss(id), 0)
  // Portalled to <body>, beside dialogs and the drawer rather than inside the page.
  return createPortal(
    <div data-toaster aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-4 z-[60] flex flex-col items-center gap-2 px-4" data-testid="toaster">
      {toasts.map((t) => (
        <div
          key={t.id}
          role={t.tone === 'error' ? 'alert' : 'status'}
          className={cn(
            'pointer-events-auto flex max-w-[440px] items-center gap-2 rounded-xl border py-1.5 pr-1.5 pl-4 text-sm shadow-[0_8px_24px_color-mix(in_srgb,var(--foreground)_14%,transparent)]',
            t.tone === 'error' ? 'border-danger-border bg-danger text-danger-foreground' : 'border-border bg-foreground text-background',
          )}
        >
          <span className="flex-1 py-2">{t.message}</span>
          {t.action && (
            <button
              type="button"
              className="h-11 rounded-lg px-3 font-semibold underline-offset-2 hover:underline sm:h-9"
              onClick={() => {
                t.action!.run()
                dismissSoon(t.id)
              }}
            >
              {t.action.label}
            </button>
          )}
          <button type="button" aria-label="Dismiss" onClick={() => dismissSoon(t.id)} className="flex size-11 items-center justify-center rounded-lg opacity-80 hover:opacity-100 sm:size-9">
            <X className="size-4" aria-hidden />
          </button>
        </div>
      ))}
    </div>,
    document.body,
  )
}
