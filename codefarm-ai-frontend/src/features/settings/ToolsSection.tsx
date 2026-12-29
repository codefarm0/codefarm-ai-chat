import { useTools } from '@/api/queries'
import type { ToolInfo } from '@/api/types'
import { FormError } from '@/components/Field'
import { cn } from '@/lib/utils'

/** What the assistant can use. Read only: the server's configuration decides. */
export function ToolsSection() {
  const tools = useTools()
  if (tools.isError) return <FormError message="Couldn’t load the tools." />
  if (!tools.data) return <p className="text-sm text-muted-foreground">Loading…</p>
  const builtIn = tools.data.filter((t) => t.source === 'built_in')
  const servers = [...new Set(tools.data.filter((t) => t.source === 'mcp').map((t) => t.server ?? ''))]
  return (
    <>
      <div className="flex flex-col gap-3">
        <h2 className="text-[17px] font-semibold">Built-in tools</h2>
        <p className="max-w-[560px] text-sm text-muted-foreground">
          Models that can use tools may call these. A tool that changes something always asks you first.
        </p>
        <ToolList label="Built-in tools" tools={builtIn} />
      </div>
      <div className="flex flex-col gap-3 border-t border-border-subtle pt-5">
        <h2 className="text-[17px] font-semibold">MCP servers</h2>
        <p className="max-w-[560px] text-sm text-muted-foreground">
          Programs that add tools through the Model Context Protocol. Only servers listed in <code>mcp-servers.yaml</code> on the
          server are used. Their tools ask first unless listed as read-only there, and what they return is treated as untrusted.
        </p>
        {servers.length === 0 ? (
          <p className="text-sm text-muted-foreground">No MCP server is connected.</p>
        ) : (
          servers.map((server) => (
            <section key={server} className="flex flex-col gap-2" aria-labelledby={`mcp-${server}`}>
              <h3 id={`mcp-${server}`} className="text-sm font-semibold">
                {server}
              </h3>
              <ToolList label={`Tools of ${server}`} tools={tools.data.filter((t) => t.server === server)} />
            </section>
          ))
        )}
      </div>
    </>
  )
}

function ToolList({ label, tools }: { label: string; tools: ToolInfo[] }) {
  return (
    <ul className="overflow-hidden rounded-[var(--radius-card)] border border-border-subtle" aria-label={label}>
      {tools.map((t) => (
        <li key={t.name} data-testid="tool-row" className="flex items-center gap-3 border-b border-border-subtle px-3.5 py-3 last:border-b-0">
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="text-sm font-medium">{t.title}</span>
            <span className="text-xs text-muted-foreground">{t.description}</span>
          </span>
          <span
            className={cn(
              'shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold',
              t.needsApproval ? 'bg-warning text-warning-foreground' : 'bg-muted text-muted-foreground',
            )}
          >
            {t.needsApproval ? 'Asks first' : 'Runs without asking'}
          </span>
        </li>
      ))}
    </ul>
  )
}
