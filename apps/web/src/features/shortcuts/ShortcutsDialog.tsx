import { Dialog, DialogContent } from '@/components/ui/dialog'
import { isMac, shortcutList } from './shortcuts'
import { useShortcutsStore } from './store'

export function ShortcutsDialog() {
  const open = useShortcutsStore((s) => s.helpOpen)
  const setOpen = useShortcutsStore((s) => s.setHelpOpen)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent title="Keyboard shortcuts">
        <dl className="flex flex-col">
          {shortcutList(isMac()).map((s) => (
            <div key={s.id} className="flex min-h-10 items-center justify-between gap-4 border-b border-border-subtle text-sm last:border-0">
              <dt>{s.label}</dt>
              <dd className="flex gap-1">
                {s.keys.map((k) => (
                  <kbd key={k} className="min-w-7 rounded-md border border-border bg-background px-1.5 py-0.5 text-center font-mono text-xs">
                    {k}
                  </kbd>
                ))}
              </dd>
            </div>
          ))}
        </dl>
      </DialogContent>
    </Dialog>
  )
}
