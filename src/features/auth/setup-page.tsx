import { useState } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { useNavigate } from '@tanstack/react-router'
import { useForm } from 'react-hook-form'

import { CheckField } from '@/components/form-field'
import { Button } from '@/components/ui/button'
import { ApiRequestError } from '@/lib/api'
import { AuthLayout, FormError } from './auth-layout'
import { useApi, useAuth } from './auth-context'
import { forgetAgeConfirmed } from './pending-signup'
import { AGE_CONFIRMATION_TEXT_VERSION, setupSchema, type SetupValues } from './schemas'

// For a signed-in person who has no FitSphere account yet (for example they confirmed their
// email but closed the tab before the account was created).
export function SetupPage() {
  const api = useApi()
  const { signOut } = useAuth()
  const navigate = useNavigate()
  const [failure, setFailure] = useState<string | null>(null)
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<SetupValues>({ resolver: zodResolver(setupSchema) })

  async function onSubmit() {
    setFailure(null)
    try {
      await api.post('/v1/coach/account', {
        ageConfirmed: true,
        ageConfirmationTextVersion: AGE_CONFIRMATION_TEXT_VERSION,
      })
    } catch (error) {
      const code = error instanceof ApiRequestError ? error.code : ''
      setFailure(
        code === 'EMAIL_NOT_VERIFIED'
          ? 'Confirm your email address first, then try again.'
          : code === 'NETWORK'
            ? 'We could not reach the server. Check that it is running and your connection works, then try again.'
            : 'We could not finish setting up your account. Try again.',
      )
      return
    }
    forgetAgeConfirmed()
    await navigate({ to: '/welcome' })
  }

  // A signed-in person is never sent to /login, so this is the way back to it.
  async function switchAccount() {
    await signOut()
    await navigate({ to: '/login' })
  }

  return (
    <AuthLayout title="One more step" subtitle="Confirm these to finish setting up your account.">
      <form onSubmit={(e) => void handleSubmit(onSubmit)(e)} noValidate className="space-y-4">
        <FormError>{failure}</FormError>
        <CheckField
          label="I am 18 years old or older."
          error={errors.ageConfirmed?.message}
          {...register('ageConfirmed')}
        />
        <CheckField
          label="I agree to the terms of use and privacy policy."
          error={errors.termsAccepted?.message}
          {...register('termsAccepted')}
        />
        <Button type="submit" className="w-full" disabled={isSubmitting}>
          {isSubmitting ? 'Saving…' : 'Continue'}
        </Button>
        <Button type="button" variant="ghost" className="w-full" onClick={() => void switchAccount()}>
          Use a different account
        </Button>
      </form>
    </AuthLayout>
  )
}
