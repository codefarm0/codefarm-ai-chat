/** shadcn/ui-style dropdown menu on Radix: keyboard navigation, typeahead and focus return come from Radix. */
import { Check, ChevronRight } from 'lucide-react'
import { DropdownMenu as Primitive } from 'radix-ui'
import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

export const DropdownMenu = Primitive.Root
export const DropdownMenuTrigger = Primitive.Trigger
export const DropdownMenuRadioGroup = Primitive.RadioGroup
export const DropdownMenuGroup = Primitive.Group
export const DropdownMenuSub = Primitive.Sub

export function DropdownMenuContent({ className, sideOffset = 6, ...props }: ComponentProps<typeof Primitive.Content>) {
  return (
    <Primitive.Portal>
      <Primitive.Content
        sideOffset={sideOffset}
        collisionPadding={12}
        className={cn(contentClass, className)}
        {...props}
      />
    </Primitive.Portal>
  )
}

const contentClass =
  'z-50 min-w-[200px] overflow-hidden rounded-xl border border-border bg-surface p-1 text-foreground shadow-[0_12px_32px_color-mix(in_srgb,var(--foreground)_14%,transparent)]'

const itemClass =
  'relative flex min-h-11 cursor-default items-center gap-2.5 rounded-lg px-2.5 text-sm outline-none select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[highlighted]:bg-muted sm:min-h-9 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground'

export function DropdownMenuItem({ className, variant, ...props }: ComponentProps<typeof Primitive.Item> & { variant?: 'danger' }) {
  return (
    <Primitive.Item
      className={cn(itemClass, variant === 'danger' && 'text-danger-foreground data-[highlighted]:bg-danger [&_svg]:text-danger-foreground', className)}
      {...props}
    />
  )
}

export function DropdownMenuRadioItem({ className, children, ...props }: ComponentProps<typeof Primitive.RadioItem>) {
  return (
    <Primitive.RadioItem className={cn(itemClass, 'pr-9', className)} {...props}>
      {children}
      <Primitive.ItemIndicator className="absolute right-2.5 flex items-center">
        <Check className="!text-primary" aria-hidden />
      </Primitive.ItemIndicator>
    </Primitive.RadioItem>
  )
}

export function DropdownMenuLabel({ className, ...props }: ComponentProps<typeof Primitive.Label>) {
  return <Primitive.Label className={cn('px-2.5 pt-2 pb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase', className)} {...props} />
}

export function DropdownMenuSeparator({ className, ...props }: ComponentProps<typeof Primitive.Separator>) {
  return <Primitive.Separator className={cn('-mx-1 my-1 h-px bg-border-subtle', className)} {...props} />
}

export function DropdownMenuSubTrigger({ className, children, ...props }: ComponentProps<typeof Primitive.SubTrigger>) {
  return (
    <Primitive.SubTrigger className={cn(itemClass, 'data-[state=open]:bg-muted', className)} {...props}>
      {children}
      <ChevronRight className="ml-auto" aria-hidden />
    </Primitive.SubTrigger>
  )
}

export function DropdownMenuSubContent({ className, ...props }: ComponentProps<typeof Primitive.SubContent>) {
  return (
    <Primitive.Portal>
      <Primitive.SubContent collisionPadding={12} className={cn(contentClass, 'max-h-[60dvh] max-w-[260px] overflow-y-auto', className)} {...props} />
    </Primitive.Portal>
  )
}
