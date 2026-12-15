/** shadcn/ui-style popover on Radix: focus moves in, Escape closes, focus returns to the trigger. */
import { Popover as Primitive } from 'radix-ui'
import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

export const Popover = Primitive.Root
export const PopoverTrigger = Primitive.Trigger

export function PopoverContent({ className, sideOffset = 6, ...props }: ComponentProps<typeof Primitive.Content>) {
  return (
    <Primitive.Portal>
      <Primitive.Content
        sideOffset={sideOffset}
        collisionPadding={12}
        className={cn(
          'z-50 w-[min(340px,calc(100vw-24px))] rounded-[var(--radius-card)] border border-border bg-surface p-4 text-sm text-foreground shadow-[0_12px_32px_color-mix(in_srgb,var(--foreground)_14%,transparent)] outline-none',
          className,
        )}
        {...props}
      />
    </Primitive.Portal>
  )
}
