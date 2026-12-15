import { Switch as Primitive } from 'radix-ui'
import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

/** On or off, applied at once. ::after makes the touch target 44px tall. */
export function Switch({ className, ...props }: ComponentProps<typeof Primitive.Root>) {
  return (
    <Primitive.Root
      className={cn(
        'relative flex h-[30px] w-[52px] shrink-0 items-center rounded-full bg-border p-[3px] transition-colors after:absolute after:inset-x-0 after:-inset-y-2 data-[state=checked]:bg-primary disabled:opacity-50',
        className,
      )}
      {...props}
    >
      <Primitive.Thumb className="block size-6 rounded-full bg-surface shadow-sm transition-transform data-[state=checked]:translate-x-[22px]" />
    </Primitive.Root>
  )
}
