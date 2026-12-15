import { ChevronDown } from 'lucide-react'
import { useAssistants } from '@/api/queries'
import { DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { assistantIcon } from './icon'

const GENERAL = 'general'

/** Changes who answers next in an open chat. Earlier answers stay as they are. */
export function AssistantPicker({ value, onChange, variant = 'chip' }: { value: string | null; onChange: (assistantId: string | null) => void; variant?: 'chip' | 'subtitle' }) {
  const assistants = useAssistants().data ?? []
  const current = assistants.find((a) => a.id === value)
  const name = current?.name ?? 'General'
  const Icon = assistantIcon(current)
  const chip = variant === 'chip'
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Assistant: ${name}. Change assistant`}
        data-testid={chip ? 'assistant-chip' : 'assistant-subtitle'}
        className={cn(
          'flex items-center gap-2',
          chip
            ? 'h-10 rounded-[10px] border border-border px-3 text-sm font-medium hover:bg-muted data-[state=open]:bg-muted'
            : 'relative h-6 min-w-0 gap-1 rounded-md px-1.5 text-xs text-muted-foreground after:absolute after:inset-x-0 after:-top-1 after:-bottom-3',
        )}
      >
        <Icon className={cn('shrink-0', chip ? 'size-4 text-primary' : 'size-3.5')} aria-hidden />
        <span className={cn('max-w-[130px] truncate', chip && 'hidden @4xl:inline')}>{name}</span>
        <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align={chip ? 'start' : 'center'} className="max-h-[70dvh] w-[300px] overflow-y-auto">
        <DropdownMenuLabel>Assistant for the next answers</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={current?.id ?? GENERAL} onValueChange={(v) => v !== (current?.id ?? GENERAL) && onChange(v === GENERAL ? null : v)}>
          {[{ id: GENERAL, name: 'General', description: 'Answers directly, with your custom instructions.' }, ...assistants].map((a) => (
            <DropdownMenuRadioItem key={a.id} value={a.id} className="py-2">
              <span className="flex min-w-0 flex-col">
                <span className="truncate font-medium">{a.name}</span>
                {a.description && <span className="text-xs leading-snug text-muted-foreground">{a.description}</span>}
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
