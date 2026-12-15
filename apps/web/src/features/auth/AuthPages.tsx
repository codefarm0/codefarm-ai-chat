/**
 * Sign in and create account, from the "Sign in" mockup. Field errors are checked in the
 * browser first, then the server's problem details are shown as they come.
 */
import { useQueryClient } from '@tanstack/react-query'
import { useId, useState, type FormEvent, type ReactNode } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router'
import { ApiError } from '@/api/client'
import { login, register } from '@/api/mutations'
import { queryKeys, useCurrentUser } from '@/api/queries'
import type { User } from '@/api/types'
import { Logo } from '@/components/Logo'
import { Button } from '@/components/ui/button'
import { safeNext } from '../layout/AppLayout'

export const MIN_PASSWORD = 12
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function Field({
  label,
  error,
  hint,
  ...input
}: { label: string; error?: string; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  const id = useId()
  const describedBy = [error ? `${id}-error` : null, hint ? `${id}-hint` : null].filter(Boolean).join(' ') || undefined
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[13px] font-medium">
        {label}
      </label>
      <input
        id={id}
        aria-invalid={!!error}
        aria-describedby={describedBy}
        className="h-11 rounded-[var(--radius-control)] border border-input bg-surface px-3 text-[15px] outline-none focus:border-ring aria-[invalid=true]:border-danger-border"
        {...input}
      />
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

function AuthFrame({ title, subtitle, children, footer }: { title: string; subtitle: string; children: ReactNode; footer: ReactNode }) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-background px-4 py-12 text-foreground">
      <div className="flex w-full max-w-[400px] flex-col gap-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <Logo className="size-12 rounded-[14px]" size={26} />
          <h1 className="font-display text-[28px] font-semibold tracking-tight">{title}</h1>
          <p className="text-sm text-muted-foreground">{subtitle}</p>
        </div>
        {children}
        <p className="text-center text-sm text-muted-foreground">{footer}</p>
      </div>
    </main>
  )
}

const formClass =
  'flex flex-col gap-4 rounded-[var(--radius-panel)] border border-border-subtle bg-surface p-6 shadow-[0_10px_32px_color-mix(in_srgb,var(--foreground)_6%,transparent)]'

function useSignedIn() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const next = safeNext(params.get('next'))
  return {
    next,
    async done(user: User) {
      // Anything cached belonged to the previous session.
      queryClient.clear()
      queryClient.setQueryData(queryKeys.me, user)
      await navigate(next, { replace: true })
    },
  }
}

function FormError({ message }: { message: string | null }) {
  if (!message) return null
  return (
    <p role="alert" className="rounded-[var(--radius-control)] border border-danger-border bg-danger px-3 py-2.5 text-[13px] text-danger-foreground" data-testid="auth-error">
      {message}
    </p>
  )
}

const serverMessage = (e: unknown) =>
  e instanceof ApiError ? e.message : 'Couldn’t reach the server. Check your connection and try again.'

export function LoginPage() {
  const me = useCurrentUser()
  const { next, done } = useSignedIn()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [rememberMe, setRememberMe] = useState(true)
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({})
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  if (me.data) return <Navigate to={next} replace />

  async function submit(e: FormEvent) {
    e.preventDefault()
    const found = {
      ...(!EMAIL.test(email.trim()) ? { email: 'Enter your email address.' } : {}),
      ...(!password ? { password: 'Enter your password.' } : {}),
    }
    setErrors(found)
    setError(null)
    if (Object.keys(found).length > 0) return
    setBusy(true)
    try {
      await done(await login({ email: email.trim(), password, rememberMe }))
    } catch (err) {
      setError(serverMessage(err))
      setBusy(false)
    }
  }

  return (
    <AuthFrame
      title="Sign in to Codefarm AI"
      subtitle="Your conversations stay on this machine."
      footer={
        <>
          New here?{' '}
          <Link to={next === '/' ? '/register' : `/register?next=${encodeURIComponent(next)}`} className="font-semibold text-primary underline-offset-2 hover:underline">
            Create an account
          </Link>
        </>
      }
    >
      <form onSubmit={(e) => void submit(e)} className={formClass} noValidate aria-label="Sign in">
        <FormError message={error} />
        <Field label="Email" type="email" autoComplete="email" placeholder="you@example.com" value={email} error={errors.email} onChange={(e) => setEmail(e.target.value)} autoFocus />
        <Field label="Password" type="password" autoComplete="current-password" value={password} error={errors.password} onChange={(e) => setPassword(e.target.value)} />
        <label className="flex min-h-11 items-center gap-2.5 text-[13px] text-muted-foreground">
          <input type="checkbox" checked={rememberMe} onChange={(e) => setRememberMe(e.target.checked)} className="size-[18px] accent-primary" />
          Keep me signed in
        </label>
        <Button type="submit" size="lg" disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>
    </AuthFrame>
  )
}

export function RegisterPage() {
  const me = useCurrentUser()
  const { next, done } = useSignedIn()
  const [displayName, setDisplayName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [errors, setErrors] = useState<{ displayName?: string; email?: string; password?: string }>({})
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  if (me.data) return <Navigate to={next} replace />

  async function submit(e: FormEvent) {
    e.preventDefault()
    const found = {
      ...(!displayName.trim() ? { displayName: 'Enter your name.' } : {}),
      ...(!EMAIL.test(email.trim()) ? { email: 'Enter a valid email address.' } : {}),
      ...(password.length < MIN_PASSWORD ? { password: `Use at least ${MIN_PASSWORD} characters.` } : {}),
    }
    setErrors(found)
    setError(null)
    if (Object.keys(found).length > 0) return
    setBusy(true)
    try {
      await done(await register({ displayName: displayName.trim(), email: email.trim(), password }))
    } catch (err) {
      setError(serverMessage(err))
      setBusy(false)
    }
  }

  return (
    <AuthFrame
      title="Create your account"
      subtitle="Everything you add stays on this machine."
      footer={
        <>
          Already have an account?{' '}
          <Link to={next === '/' ? '/login' : `/login?next=${encodeURIComponent(next)}`} className="font-semibold text-primary underline-offset-2 hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={(e) => void submit(e)} className={formClass} noValidate aria-label="Create account">
        <FormError message={error} />
        <Field label="Name" autoComplete="name" maxLength={80} value={displayName} error={errors.displayName} onChange={(e) => setDisplayName(e.target.value)} autoFocus />
        <Field label="Email" type="email" autoComplete="email" placeholder="you@example.com" value={email} error={errors.email} onChange={(e) => setEmail(e.target.value)} />
        <Field
          label="Password"
          type="password"
          autoComplete="new-password"
          value={password}
          error={errors.password}
          hint={`At least ${MIN_PASSWORD} characters.`}
          onChange={(e) => setPassword(e.target.value)}
        />
        <Button type="submit" size="lg" disabled={busy}>
          {busy ? 'Creating account…' : 'Create account'}
        </Button>
      </form>
    </AuthFrame>
  )
}
