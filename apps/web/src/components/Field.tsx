/** Labelled inputs with a hint or an error, wired up for screen readers. */
import { useId, type ComponentProps, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

export const controlClass =
  'rounded-[var(--radius-control)] border border-input bg-surface px-3 text-[15px] outline-none focus:border-ring aria-[invalid=true]:border-danger-border'

interface FieldProps {
  label: string
  error?: string
  hint?: string
}

function Wrapper({ id, label, error, hint, children }: FieldProps & { id: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[13px] font-medium">
        {label}
      </label>
      {children}
      {hint && !error && (
        <span id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </span>
      )}
      {error && (
        <span id={`${id}-error`} className="text-xs text-danger-foreground">
          {error}
        </span>
      )}
    </div>
  )
}

const aria = (id: string, { error, hint }: Partial<FieldProps>) => ({
  id,
  'aria-invalid': !!error,
  'aria-describedby': error ? `${id}-error` : hint ? `${id}-hint` : undefined,
})

export function Field({ label, error, hint, className, ...input }: FieldProps & ComponentProps<'input'>) {
  const id = useId()
  return (
    <Wrapper id={id} label={label} error={error} hint={hint}>
      <input {...aria(id, { error, hint })} className={cn('h-11', controlClass, className)} {...input} />
    </Wrapper>
  )
}

export function TextArea({ label, error, hint, className, ...input }: FieldProps & ComponentProps<'textarea'>) {
  const id = useId()
  return (
    <Wrapper id={id} label={label} error={error} hint={hint}>
      <textarea {...aria(id, { error, hint })} className={cn('resize-y py-2.5 leading-normal', controlClass, className)} {...input} />
    </Wrapper>
  )
}

export function Select({ label, error, hint, className, ...input }: FieldProps & ComponentProps<'select'>) {
  const id = useId()
  return (
    <Wrapper id={id} label={label} error={error} hint={hint}>
      <select {...aria(id, { error, hint })} className={cn('h-11', controlClass, className)} {...input} />
    </Wrapper>
  )
}

export function FormError({ message }: { message: string | null | undefined }) {
  if (!message) return null
  return (
    <p role="alert" className="text-[13px] text-danger-foreground">
      {message}
    </p>
  )
}
