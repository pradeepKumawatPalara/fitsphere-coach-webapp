import { useEffect, useRef, useState } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { Link, useNavigate } from '@tanstack/react-router'
import { useForm } from 'react-hook-form'

import { PasswordField } from '@/components/form-field'
import { LoadingState } from '@/components/page-states'
import { Button } from '@/components/ui/button'
import { AuthLayout, FormError } from './auth-layout'
import { useAuth } from './auth-context'
import { AuthFlowError } from './auth-service'
import { newPasswordSchema, type NewPasswordValues } from './schemas'

// Where the link in the reset email lands. The one-time code in the link gives a short session
// that can do one thing: set a new password.
export function ResetPage({ code }: { code?: string | undefined }) {
  const { service } = useAuth()
  const navigate = useNavigate()
  const [state, setState] = useState<'checking' | 'ready' | 'invalid'>('checking')
  const [failure, setFailure] = useState<string | null>(null)
  // A link's code works once; React runs effects twice in development.
  const started = useRef(false)
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<NewPasswordValues>({ resolver: zodResolver(newPasswordSchema) })

  useEffect(() => {
    if (started.current) return
    started.current = true
    void (async () => {
      if (!code) return setState('invalid')
      try {
        await service.completeLink(code)
        setState('ready')
      } catch {
        setState('invalid')
      }
    })()
  }, [code, service])

  async function onSubmit(values: NewPasswordValues) {
    setFailure(null)
    try {
      await service.setNewPassword(values.password)
    } catch (error) {
      setFailure(
        error instanceof AuthFlowError && error.failure === 'weak_password'
          ? 'That password is too easy to guess. Try a longer one.'
          : 'We could not change your password right now. Try again.',
      )
      return
    }
    await navigate({ to: '/login', search: { reset: true } })
  }

  if (state === 'checking') {
    return (
      <AuthLayout title="Checking your link">
        <LoadingState label="Checking your link" />
      </AuthLayout>
    )
  }

  if (state === 'invalid') {
    return (
      <AuthLayout
        title="This link did not work"
        subtitle="It may have expired, or been used already. Ask for a new one."
      >
        <Link to="/forgot" className="text-sm font-bold underline">
          Send a new link
        </Link>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout title="Choose a new password">
      <form onSubmit={(e) => void handleSubmit(onSubmit)(e)} noValidate className="space-y-4">
        <FormError>{failure}</FormError>
        <PasswordField
          label="New password"
          autoComplete="new-password"
          hint="At least 10 characters, with a letter and a number."
          error={errors.password?.message}
          {...register('password')}
        />
        <Button type="submit" className="w-full" disabled={isSubmitting}>
          {isSubmitting ? 'Saving…' : 'Change password'}
        </Button>
      </form>
    </AuthLayout>
  )
}
