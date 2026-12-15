import { ChevronDown, Cpu } from 'lucide-react'
import { useModels } from '@/api/queries'
import type { Model } from '@/api/types'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'

export const contextK = (m: Model) => `${Math.round(m.contextWindow / 1024)}K`

export function describeModel(m: Model): string {
  return [m.runtimeModel, `${contextK(m)} context`, m.capabilities.includes('thinking') ? 'reasoning' : null, m.capabilities.includes('tools') ? 'tools' : null]
    .filter(Boolean)
    .join(' · ')
}

/**
 * Chooses the model for the next answers. `chip` is the desktop header control; `subtitle`
 * is the small line under the title on phones, as in the Mobile mockup.
 */
export function ModelPicker({
  value,
  onChange,
  variant = 'chip',
  disabled = false,
}: {
  value: string | undefined
  onChange: (modelId: string) => void
  variant?: 'chip' | 'subtitle'
  disabled?: boolean
}) {
  const models = useModels()
  const list = models.data ?? []
  const current = list.find((m) => m.id === value) ?? list.find((m) => m.isDefault)
  if (!current) return null

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={disabled}
        aria-label={`Model: ${current.runtimeModel}. Change model`}
        data-testid={variant === 'chip' ? 'model-chip' : 'model-subtitle'}
        className={cn(
          'flex items-center gap-2 disabled:opacity-60',
          variant === 'chip'
            ? 'h-10 rounded-[10px] border border-border px-3 text-sm font-medium hover:bg-muted data-[state=open]:bg-muted'
            : 'h-6 max-w-full gap-1 rounded-md px-1.5 text-xs text-muted-foreground',
        )}
      >
        {variant === 'chip' && <Cpu className="size-4 text-primary" aria-hidden />}
        <span className="truncate">{current.runtimeModel}</span>
        {variant === 'chip' && <span className="hidden text-xs font-normal text-muted-foreground @4xl:inline">{contextK(current)}</span>}
        <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align={variant === 'chip' ? 'start' : 'center'} className="w-[300px]">
        <DropdownMenuLabel>Model for the next answers</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={current.id} onValueChange={(id) => id !== current.id && onChange(id)}>
          {list.map((m) => (
            <DropdownMenuRadioItem key={m.id} value={m.id} disabled={!m.available} className="py-2">
              <span className="flex min-w-0 flex-col">
                <span className="font-medium">
                  {m.displayName}
                  {!m.available && <span className="ml-1.5 text-xs font-normal text-muted-foreground">Not installed</span>}
                </span>
                <span className="text-xs leading-snug text-muted-foreground">{describeModel(m)}</span>
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
