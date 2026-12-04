import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { toast } from 'sonner'

import { LoadingState } from '@/components/page-states'
import { AuthLayout } from '@/features/auth/auth-layout'
import { useAcceptInvitation } from '@/features/app/queries'
import { ApiRequestError } from '@/lib/api'
import { INVITE_MESSAGES, forgetInviteToken, rememberInviteToken, joinedText } from './pending-invite'

// Where the link in an invitation email lands, for someone who is signed in. (Signed out, the route
// remembers the link and sends them to log in or create an account first.)
export function AcceptInvitePage({ token }: { token?: string | undefined }) {
  const accept = useAcceptInvitation()
  const navigate = useNavigate()
  const [message, setMessage] = useState<string | null>(null)
  // The link works once; React runs effects twice in development.
  const started = useRef(false)

  useEffect(() => {
    if (started.current) return
    started.current = true
    void (async () => {
      if (!token) return setMessage(INVITE_MESSAGES.INVITE_INVALID ?? '')
      try {
        const joined = await accept.mutateAsync({ token })
        forgetInviteToken()
        toast.success(joinedText(joined.team))
        await navigate({ to: '/dashboard' })
      } catch (error) {
        if (error instanceof ApiRequestError && error.code === 'ACCOUNT_SETUP_REQUIRED') {
          // Signed in but no FitSphere account yet: finish that, then the welcome page joins them.
          rememberInviteToken(token)
          await navigate({ to: '/setup' })
          return
        }
        forgetInviteToken()
        setMessage(error instanceof ApiRequestError ? (INVITE_MESSAGES[error.code] ?? 'We could not open this invitation. Try again.') : 'We could not open this invitation. Try again.')
      }
    })()
  }, [token, accept, navigate])

  if (!message) {
    return (
      <AuthLayout title="Joining your team">
        <LoadingState label="Joining your team" />
      </AuthLayout>
    )
  }

  return (
    <AuthLayout title="We could not open this invitation" subtitle={message}>
      <Link to="/dashboard" className="text-sm font-bold underline">
        Go to your dashboard
      </Link>
    </AuthLayout>
  )
}
