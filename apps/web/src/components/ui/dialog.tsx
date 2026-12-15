/** shadcn/ui-style dialog on Radix: focus trap, Escape, focus return and aria wiring come from Radix. */
import { X } from 'lucide-react'
import { Dialog as Primitive } from 'radix-ui'
import type { ComponentProps, ReactNode } from 'react'
import { cn } from '@/lib/utils'

export const Dialog = Primitive.Root
export const DialogTrigger = Primitive.Trigger
export const DialogClose = Primitive.Close

export function DialogContent({
  className,
  children,
  title,
  description,
  onOpenAutoFocus,
  ...props
}: ComponentProps<typeof Primitive.Content> & { title: ReactNode; description?: ReactNode }) {
  return (
    <Primitive.Portal>
      <Primitive.Overlay className="fixed inset-0 z-50 bg-foreground/30" />
      <Primitive.Content
        className={cn(
          'fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-32px)] w-[calc(100vw-32px)] max-w-[440px] -translate-x-1/2 -translate-y-1/2 flex-col gap-4 overflow-y-auto rounded-[var(--radius-panel)] border border-border-subtle bg-surface p-5 text-foreground shadow-[0_16px_48px_color-mix(in_srgb,var(--foreground)_18%,transparent)]',
          className,
        )}
        {...(description ? {} : { 'aria-describedby': undefined })}
        onOpenAutoFocus={(e) => {
          onOpenAutoFocus?.(e)
          if (e.defaultPrevented) return
          // Radix focuses the first focusable element; a field marked data-autofocus wins.
          const target = (e.currentTarget as HTMLElement).querySelector<HTMLElement>('[data-autofocus]')
          if (target) {
            e.preventDefault()
            target.focus()
          }
        }}
        {...props}
      >
        <div className="flex min-w-0 flex-col gap-1 pr-10">
          <Primitive.Title className="font-display text-lg font-semibold">{title}</Primitive.Title>
          {description && <Primitive.Description className="text-sm text-muted-foreground">{description}</Primitive.Description>}
        </div>
        {children}
        {/* Last in the DOM, so Tab reaches the dialog's own controls first. */}
        <Primitive.Close aria-label="Close" className="absolute top-3 right-3 flex size-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted">
          <X className="size-5" aria-hidden />
        </Primitive.Close>
      </Primitive.Content>
    </Primitive.Portal>
  )
}

/** A full-height panel from the left: the sidebar on narrow screens. */
export function DrawerContent({
  className,
  label,
  returnFocusTo,
  ...props
}: ComponentProps<typeof Primitive.Content> & { label: string; returnFocusTo: () => HTMLElement | null }) {
  return (
    <Primitive.Portal>
      <Primitive.Overlay className="fixed inset-0 z-40 bg-foreground/30 md:hidden" />
      <Primitive.Content
        aria-describedby={undefined}
        className={cn('fixed inset-y-0 left-0 z-40 flex outline-none md:hidden', className)}
        onEscapeKeyDown={(e) => {
          // The first Escape in a search field with text clears it; only the next one closes.
          const t = e.target
          if (t instanceof HTMLInputElement && t.type === 'search' && t.value) e.preventDefault()
        }}
        onInteractOutside={(e) => {
          // Tapping Undo on a notice shouldn't also close the drawer.
          if (e.target instanceof Element && e.target.closest('[data-toaster]')) e.preventDefault()
        }}
        onCloseAutoFocus={(e) => {
          // A tap doesn't focus the button that opened the drawer, so return focus explicitly.
          const target = returnFocusTo()
          if (target) {
            e.preventDefault()
            target.focus()
          }
        }}
        {...props}
      >
        <Primitive.Title className="sr-only">{label}</Primitive.Title>
        {props.children}
      </Primitive.Content>
    </Primitive.Portal>
  )
}

/** A panel from the right, for details that sit beside the page on wide screens. */
export function SheetContent({ className, label, children, ...props }: ComponentProps<typeof Primitive.Content> & { label: string }) {
  return (
    <Primitive.Portal>
      <Primitive.Overlay className="fixed inset-0 z-40 bg-foreground/30" />
      <Primitive.Content
        aria-describedby={undefined}
        className={cn('fixed inset-y-0 right-0 z-40 flex w-full max-w-[420px] outline-none', className)}
        {...props}
      >
        <Primitive.Title className="sr-only">{label}</Primitive.Title>
        {children}
      </Primitive.Content>
    </Primitive.Portal>
  )
}
