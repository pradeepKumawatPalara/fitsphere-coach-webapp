import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'

import { LoadingState } from '@/components/page-states'
import { ApiRequestError } from '@/lib/api'
import { AuthLayout } from './auth-layout'
import { useApi, useAuth } from './auth-context'
import { ageWasConfirmed, forgetAgeConfirmed } from './pending-signup'
import { AGE_CONFIRMATION_TEXT_VERSION } from './schemas'

// Where the confirmation link in the sign-up email lands. It swaps the one-time code in the link
// for a session, creates the FitSphere account, and moves on to naming the team.
export function VerifiedPage({ code }: { code?: string | undefined }) {
  const { service } = useAuth()
  const api = useApi()
  const navigate = useNavigate()
  const [state, setState] = useState<'working' | 'invalid' | 'unfinished'>('working')
  // A link's code works once. React runs effects twice in development, so guard against a second try.
  const started = useRef(false)

  useEffect(() => {
    if (started.current) return
    started.current = true
    void (async () => {
      if (!code) return setState('invalid')
      try {
        await service.completeLink(code)
      } catch {
        return setState('invalid')
      }
      if (!ageWasConfirmed()) {
        await navigate({ to: '/setup' })
        return
      }
      try {
        await api.post('/v1/coach/account', {
          ageConfirmed: true,
          ageConfirmationTextVersion: AGE_CONFIRMATION_TEXT_VERSION,
        })
      } catch (error) {
        if (error instanceof ApiRequestError && error.code === 'AGE_CONFIRMATION_REQUIRED') {
          await navigate({ to: '/setup' })
          return
        }
        return setState('unfinished')
      }
      forgetAgeConfirmed()
      await navigate({ to: '/welcome' })
    })()
  }, [code, service, api, navigate])

  if (state === 'working') {
    return (
      <AuthLayout title="Confirming your email">
        <LoadingState label="Confirming your email" />
      </AuthLayout>
    )
  }

  if (state === 'unfinished') {
    return (
      <AuthLayout
        title="Almost there"
        subtitle="Your email is confirmed, but we could not finish setting up your account."
      >
        <Link to="/setup" className="font-bold underline">
          Try again
        </Link>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout
      title="This link did not work"
      subtitle="It may have expired, or it was opened in a different browser from the one you signed up in. If you already confirmed your email, log in."
    >
      <div className="flex flex-col gap-2 text-sm">
        <Link to="/login" className="font-bold underline">
          Log in
        </Link>
        <Link to="/signup" className="font-bold underline">
          Create an account again
        </Link>
      </div>
    </AuthLayout>
  )
}
