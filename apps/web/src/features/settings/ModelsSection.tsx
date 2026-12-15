import { useModels, useSettings } from '@/api/queries'
import { FormError, Select } from '@/components/Field'
import { errorMessage } from '@/lib/errorMessage'
import { cn } from '@/lib/utils'
import { toast, toastError } from '@/stores/toast'
import { describeModel } from '../chat/ModelPicker'
import { useUpdateSettings } from './useUpdateSettings'

export function ModelsSection() {
  const models = useModels()
  const settings = useSettings()
  const update = useUpdateSettings()
  if (models.isError || settings.isError) return <FormError message="Couldn’t load the models." />
  if (!models.data || !settings.data) return <p className="text-sm text-muted-foreground">Loading…</p>
  const serverDefault = models.data.find((m) => m.isDefault)
  return (
    <>
      <div className="flex max-w-[480px] flex-col gap-3">
        <h2 className="text-[17px] font-semibold">Default model</h2>
        <Select
          label="Model for new chats"
          hint="An assistant with its own model uses that one. You can still change it in each chat."
          value={settings.data.defaultModelId ?? ''}
          onChange={(e) =>
            void update({ defaultModelId: e.target.value || null }).then(
              () => toast('Default model saved'),
              (err: unknown) => toastError(errorMessage(err)),
            )
          }
        >
          <option value="">Automatic{serverDefault ? ` (${serverDefault.displayName})` : ''}</option>
          {models.data.map((m) => (
            <option key={m.id} value={m.id} disabled={!m.available}>
              {m.displayName}
            </option>
          ))}
        </Select>
      </div>
      <div className="flex flex-col gap-3 border-t border-border-subtle pt-5">
        <h2 className="text-[17px] font-semibold">Models on this machine</h2>
        <ul className="overflow-hidden rounded-[var(--radius-card)] border border-border-subtle" aria-label="Models">
          {models.data.map((m) => (
            <li key={m.id} className="flex items-center gap-3 border-b border-border-subtle px-3.5 py-3 last:border-b-0">
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-sm font-medium">{m.displayName}</span>
                <span className="text-xs text-muted-foreground">{describeModel(m)}</span>
              </span>
              <span className={cn('rounded-md px-2 py-0.5 text-xs font-semibold', m.available ? 'bg-accent text-accent-foreground' : 'bg-muted text-muted-foreground')}>{m.available ? 'Installed' : 'Not installed'}</span>
            </li>
          ))}
        </ul>
      </div>
    </>
  )
}
