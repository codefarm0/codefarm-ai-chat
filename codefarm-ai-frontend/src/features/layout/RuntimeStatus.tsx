import { useHealth } from '@/api/queries'
import { cn } from '@/lib/utils'

export function RuntimeStatus() {
  const { data, isError } = useHealth()
  const up = !isError && data?.components.ollama.status === 'up'
  const label = isError ? 'API unreachable' : !data ? 'Checking…' : up ? 'Ollama connected · local' : 'Ollama not running'
  return (
    <span className="flex items-center gap-2 text-[13px] text-muted-foreground" data-testid="runtime-status" role="status">
      <span aria-hidden className={cn('size-2 rounded-full', up ? 'bg-primary' : data || isError ? 'bg-danger-foreground' : 'bg-border')} />
      {label}
    </span>
  )
}
