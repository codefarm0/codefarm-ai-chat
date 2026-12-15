import { Plus, Settings2 } from 'lucide-react'
import { RadioGroup } from 'radix-ui'
import { Link } from 'react-router'
import { useAssistants } from '@/api/queries'
import type { Assistant } from '@/api/types'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { useComposerStore } from '@/stores/composer'
import { assistantIcon } from './icon'

const GENERAL = 'general'
const pill = 'flex h-11 items-center gap-2 rounded-full border px-4 text-sm'

function Choice({ value, assistant, label }: { value: string; assistant?: Assistant; label: string }) {
  const Icon = assistantIcon(assistant)
  return (
    <RadioGroup.Item
      value={value}
      title={assistant?.description}
      className={cn(pill, 'border-border hover:bg-muted data-[state=checked]:border-primary data-[state=checked]:bg-accent data-[state=checked]:font-semibold data-[state=checked]:text-accent-foreground')}
    >
      <Icon className="size-4" aria-hidden />
      <span className="max-w-[200px] truncate">{label}</span>
    </RadioGroup.Item>
  )
}

/** Who answers the new chat. The user's own assistants are in the menu, and join the row once chosen. */
export function NewChatAssistants() {
  const assistants = useAssistants().data ?? []
  const assistantId = useComposerStore((s) => s.newChat.assistantId)
  const setNewChat = useComposerStore((s) => s.setNewChat)
  // The assistant's own model applies, unless another one is picked afterwards.
  const choose = (id: string | undefined) => setNewChat({ assistantId: id, modelId: undefined })
  const own = assistants.filter((a) => !a.builtIn)
  const chosen = own.find((a) => a.id === assistantId)

  return (
    <div className="flex flex-wrap justify-center gap-2.5">
      <RadioGroup.Root aria-label="Assistant" value={assistantId ?? GENERAL} onValueChange={(v) => choose(v === GENERAL ? undefined : v)} className="flex flex-wrap justify-center gap-2.5">
        <Choice value={GENERAL} label="General" />
        {assistants
          .filter((a) => a.builtIn)
          .map((a) => (
            <Choice key={a.id} value={a.id} assistant={a} label={a.name} />
          ))}
        {chosen && <Choice value={chosen.id} assistant={chosen} label={chosen.name} />}
      </RadioGroup.Root>
      <DropdownMenu>
        <DropdownMenuTrigger className={cn(pill, 'border-dashed border-input text-muted-foreground hover:bg-muted hover:text-foreground')}>
          <Plus className="size-4" aria-hidden />
          Your assistants
        </DropdownMenuTrigger>
        <DropdownMenuContent className="max-w-[280px]">
          {own.length > 0 && <DropdownMenuLabel>Your assistants</DropdownMenuLabel>}
          {own.map((a) => {
            const Icon = assistantIcon(a)
            return (
              <DropdownMenuItem key={a.id} onSelect={() => choose(a.id)}>
                <Icon aria-hidden />
                <span className="truncate">{a.name}</span>
              </DropdownMenuItem>
            )
          })}
          {own.length > 0 && <DropdownMenuSeparator />}
          <DropdownMenuItem asChild>
            <Link to="/assistants/new">
              <Plus aria-hidden />
              New assistant
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link to="/assistants">
              <Settings2 aria-hidden />
              Manage assistants
            </Link>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
