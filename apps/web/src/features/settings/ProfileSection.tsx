import { zodResolver } from '@hookform/resolvers/zod'
import { useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { updateCurrentUser } from '@/api/mutations'
import { queryKeys, useCurrentUser } from '@/api/queries'
import type { User } from '@/api/types'
import { Field, FormError } from '@/components/Field'
import { Button } from '@/components/ui/button'
import { useUnsavedGuard } from '@/components/useUnsavedGuard'
import { errorMessage } from '@/lib/errorMessage'
import { profileSchema } from '@/lib/schemas'
import { toast } from '@/stores/toast'

function ProfileForm({ user }: { user: User }) {
  const queryClient = useQueryClient()
  const form = useForm({ resolver: zodResolver(profileSchema), defaultValues: { displayName: user.displayName } })
  const { errors, isDirty, isSubmitting } = form.formState
  const guard = useUnsavedGuard(isDirty)

  const save = form.handleSubmit(async (values) => {
    try {
      const updated = await updateCurrentUser(values)
      queryClient.setQueryData(queryKeys.me, updated)
      form.reset({ displayName: updated.displayName })
      toast('Profile saved')
    } catch (e) {
      form.setError('root', { message: errorMessage(e) })
    }
  })

  return (
    <form onSubmit={(e) => void save(e)} noValidate className="flex max-w-[480px] flex-col gap-4">
      <h2 className="text-[17px] font-semibold">Profile</h2>
      <Field label="Name" autoComplete="name" error={errors.displayName?.message} {...form.register('displayName')} />
      <Field label="Email" type="email" value={user.email} readOnly hint="You sign in with this address. It can’t be changed here." className="bg-background text-muted-foreground" />
      <FormError message={errors.root?.message} />
      <Button type="submit" className="h-11 self-start" disabled={!isDirty || isSubmitting}>
        {isSubmitting ? 'Saving…' : 'Save'}
      </Button>
      {guard.dialog}
    </form>
  )
}

export function ProfileSection() {
  const me = useCurrentUser()
  return me.data ? <ProfileForm user={me.data} /> : null
}
