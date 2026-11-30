import { useState } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { Link, useNavigate } from '@tanstack/react-router'
import { Mail } from 'lucide-react'
import { useForm } from 'react-hook-form'

import { PasswordField, TextField } from '@/components/form-field'
import { Button } from '@/components/ui/button'
import { AuthLayout, FormError, FormNotice } from './auth-layout'
import { useAuth } from './auth-context'
import { AuthFlowError } from './auth-service'
import { loginSchema, type LoginValues } from './schemas'

export function LoginPage({ justReset }: { justReset?: boolean }) {
  const { service } = useAuth()
  const navigate = useNavigate()
  const [failure, setFailure] = useState<{
    kind: 'wrong' | 'unconfirmed' | 'unavailable' | 'limited'
    email: string
    detail: string
    passwordLength: number
  } | null>(null)
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({ resolver: zodResolver(loginSchema) })

  async function onSubmit(values: LoginValues) {
    setFailure(null)
    const email = values.email.toLowerCase()
    try {
      await service.signIn(email, values.password)
    } catch (error) {
      const kind = error instanceof AuthFlowError ? error.failure : 'unavailable'
      setFailure({
        kind:
          kind === 'email_not_confirmed'
            ? 'unconfirmed'
            : kind === 'rate_limited'
              ? 'limited'
              : kind === 'invalid_credentials'
                ? 'wrong'
                : 'unavailable',
        email,
        detail: error instanceof AuthFlowError ? (error.detail ?? 'none') : 'no answer from the server',
        passwordLength: values.password.length,
      })
      return
    }
    await navigate({ to: '/dashboard' })
  }

  return (
    <AuthLayout
      tab="signin"
      title="Welcome back"
      subtitle="Sign in to your coach account."
      footer={
        <>
          New here?{' '}
          <Link to="/signup" className="font-extrabold text-accent-text">
            Create an account
          </Link>
        </>
      }
    >
      <form onSubmit={(e) => void handleSubmit(onSubmit)(e)} noValidate className="space-y-4">
        {justReset ? <FormNotice>Your password was changed. Log in with the new one.</FormNotice> : null}
        {failure?.kind === 'wrong' ? (
          <FormError>That email and password do not match. Check them and try again.</FormError>
        ) : null}
        {failure?.kind === 'limited' ? (
          <FormError>Too many attempts. Wait a few minutes, then try again.</FormError>
        ) : null}
        {failure?.kind === 'unavailable' ? (
          <FormError>We could not log you in right now. Try again.</FormError>
        ) : null}
        {failure?.kind === 'unconfirmed' ? (
          <FormError>
            Confirm your email first.{' '}
            <Link to="/check-email" search={{ email: failure.email }} className="underline">
              Send the link again
            </Link>
          </FormError>
        ) : null}
        {import.meta.env.DEV && failure ? (
          // Only while developing: what was sent and what came back, so a failed log-in can be explained.
          // The password itself is never shown, only its length.
          <p role="note" className="rounded-xl bg-muted p-3 font-mono text-xs break-all">
            Development details: {failure.detail}; email as typed: &quot;{failure.email}&quot;; password
            length: {failure.passwordLength}
          </p>
        ) : null}
        <TextField
          variant="auth"
          label="Email"
          type="email"
          autoComplete="email"
          placeholder="you@yourgym.com"
          error={errors.email?.message}
          {...register('email')}
        />
        <PasswordField
          variant="auth"
          label="Password"
          autoComplete="current-password"
          placeholder="Your password"
          labelAction={
            <Link to="/forgot" className="text-[13px] font-extrabold text-accent-text">
              Forgot password?
            </Link>
          }
          error={errors.password?.message}
          {...register('password')}
        />
        {/* Not wired yet: staying signed in is decided by the sign-in service, not by this screen. */}
        <label className="flex items-start gap-2.5 text-[13px] leading-[19px] font-semibold text-muted-foreground">
          <input type="checkbox" disabled className="mt-px size-[18px] flex-none accent-primary" />
          Keep me signed in on this device (coming soon)
        </label>
        <Button
          type="submit"
          className="h-[52px] w-full rounded-[14px] text-[15px] font-extrabold"
          disabled={isSubmitting}
        >
          {isSubmitting ? 'Signing in…' : 'Sign in'}
        </Button>
        <div
          aria-hidden="true"
          className="flex items-center gap-3 text-xs font-bold text-muted-foreground before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border"
        >
          or
        </div>
        {/* Not wired yet: the sign-in service has no emailed-link sign-in. */}
        <Button
          type="button"
          variant="outline"
          disabled
          className="h-12 w-full gap-2.5 rounded-[14px] bg-card text-sm font-extrabold"
        >
          <Mail aria-hidden="true" className="size-[18px]" />
          Email me a sign-in link (coming soon)
        </Button>
      </form>
    </AuthLayout>
  )
}
