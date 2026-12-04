import { useEffect, useRef, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { useAcceptInvitation, useMyInvitations } from '@/features/app/queries'
import { INVITE_MESSAGES, forgetInviteToken, joinedText, readInviteToken, roleText } from '@/features/invitations/pending-invite'
import { ApiRequestError } from '@/lib/api'
import { AuthLayout, FormError } from './auth-layout'
import { useAuth } from './auth-context'

// A new person joins the gym they were invited to. Nobody creates a gym here any more: the FitSphere admin
// onboards each gym and invites its head coach, and head coaches invite their coaches (CW-ADR-052).
export function WelcomePage() {
  const navigate = useNavigate()
  const { signOut } = useAuth()
  const accept = useAcceptInvitation()
  const mine = useMyInvitations()
  const [failure, setFailure] = useState<string | null>(null)
  const [inviteNotice, setInviteNotice] = useState<string | null>(null)
  const [joining, setJoining] = useState(() => readInviteToken() !== null)
  // The remembered link works once; React runs effects twice in development.
  const started = useRef(false)

  async function joined(team: { name: string; role: string }) {
    toast.success(joinedText(team))
    await navigate({ to: '/dashboard' })
  }

  // The person opened an invitation link before signing up: join now.
  useEffect(() => {
    const token = readInviteToken()
    if (!token || started.current) return
    started.current = true
    void (async () => {
      try {
        const result = await accept.mutateAsync({ token })
        forgetInviteToken()
        toast.success(joinedText(result.team))
        await navigate({ to: '/dashboard' })
      } catch (error) {
        forgetInviteToken()
        setJoining(false)
        setInviteNotice(error instanceof ApiRequestError ? (INVITE_MESSAGES[error.code] ?? null) : null)
      }
    })()
  }, [accept, navigate])

  async function acceptInApp(id: string) {
    setFailure(null)
    try {
      const result = await accept.mutateAsync({ invitationId: id })
      await joined(result.team)
    } catch (error) {
      setFailure(
        error instanceof ApiRequestError
          ? (INVITE_MESSAGES[error.code] ?? 'We could not join that gym. Try again.')
          : 'We could not join that gym. Try again.',
      )
    }
  }

  async function logOut() {
    await signOut()
    await navigate({ to: '/login' })
  }

  if (joining) {
    return (
      <AuthLayout title="Joining your gym" subtitle="One moment while we add you.">
        <p role="status" className="text-sm text-muted-foreground">
          Opening your invitation…
        </p>
      </AuthLayout>
    )
  }

  const invitations = mine.data?.invitations ?? []

  if (mine.isPending) {
    return (
      <AuthLayout title="Welcome to FitSphere" subtitle="Looking for your invitations…">
        <p role="status" className="text-sm text-muted-foreground">
          Loading…
        </p>
      </AuthLayout>
    )
  }

  if (invitations.length === 0) {
    return (
      <AuthLayout title="Waiting for an invitation" subtitle="Your account is ready, but you are not in a gym yet.">
        <div className="space-y-4">
          <FormError>{inviteNotice}</FormError>
          {mine.isError ? <FormError>We could not check your invitations. Refresh the page to try again.</FormError> : null}
          <p className="text-sm text-muted-foreground">
            Head coaches get an invitation link from FitSphere when their gym is set up. Coaches get one from their head coach. Open the link
            you were sent, or ask for a new one, and sign in with the email address it was sent to.
          </p>
          <Button variant="outline" className="w-full" onClick={() => void logOut()}>
            Log out
          </Button>
        </div>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout title="Join your gym" subtitle="You have been invited. Join to get started.">
      <div className="space-y-5">
        <FormError>{inviteNotice}</FormError>
        <FormError>{failure}</FormError>
        <ul className="space-y-2" aria-label="Your invitations">
          {invitations.map((invitation) => (
            <li key={invitation.id} className="flex items-center gap-3 rounded-xl bg-muted p-3">
              <div className="flex-1">
                <p className="text-sm font-bold">{invitation.teamName}</p>
                <p className="text-xs text-muted-foreground">Invited you to join as {roleText(invitation.role)}</p>
              </div>
              <Button size="sm" disabled={accept.isPending} onClick={() => void acceptInApp(invitation.id)} aria-label={`Join ${invitation.teamName}`}>
                Join
              </Button>
            </li>
          ))}
        </ul>
        <Button variant="ghost" className="w-full" onClick={() => void logOut()}>
          Log out
        </Button>
      </div>
    </AuthLayout>
  )
}
