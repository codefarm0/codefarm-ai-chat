import { zodResolver } from '@hookform/resolvers/zod'
import { useForm } from 'react-hook-form'
import { useSettings } from '@/api/queries'
import type { UserSettings } from '@/api/types'
import { FormError, TextArea } from '@/components/Field'
import { Button } from '@/components/ui/button'
import { useUnsavedGuard } from '@/components/useUnsavedGuard'
import { errorMessage } from '@/lib/errorMessage'
import { instructionsSchema } from '@/lib/schemas'
import { toast } from '@/stores/toast'
import { MemorySection } from './MemorySection'
import { useUpdateSettings } from './useUpdateSettings'

function CustomInstructions({ settings }: { settings: UserSettings }) {
  const update = useUpdateSettings()
  const form = useForm({ resolver: zodResolver(instructionsSchema), defaultValues: { customInstructions: settings.customInstructions } })
  const { errors, isDirty, isSubmitting } = form.formState
  const guard = useUnsavedGuard(isDirty)

  const save = form.handleSubmit(async (values) => {
    try {
      const updated = await update(values)
      form.reset({ customInstructions: updated.customInstructions })
      toast('Instructions saved')
    } catch (e) {
      form.setError('root', { message: errorMessage(e) })
    }
  })

  return (
    <form onSubmit={(e) => void save(e)} noValidate className="flex flex-col gap-3">
      <h2 className="text-[17px] font-semibold">Custom instructions</h2>
      <TextArea
        label="What should Codefarm AI know about how you work?"
        rows={4}
        hint="Used in every chat, together with the instructions of the project and assistant."
        error={errors.customInstructions?.message}
        {...form.register('customInstructions')}
      />
      <FormError message={errors.root?.message} />
      <Button type="submit" className="h-11 self-start" disabled={!isDirty || isSubmitting}>
        {isSubmitting ? 'Saving…' : 'Save instructions'}
      </Button>
      {guard.dialog}
    </form>
  )
}

export function PersonalisationSection() {
  const settings = useSettings()
  if (settings.isError) return <FormError message="Couldn’t load your settings." />
  if (!settings.data) return <p className="text-sm text-muted-foreground">Loading…</p>
  return (
    <>
      <CustomInstructions settings={settings.data} />
      <MemorySection enabled={settings.data.memoryEnabled} />
    </>
  )
}
