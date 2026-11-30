import { useEffect, useRef, useState } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'

import { TextField } from '@/components/form-field'
import { Button } from '@/components/ui/button'
import { useAcceptInvitation, useMyInvitations } from '@/features/app/queries'
import { INVITE_MESSAGES, forgetInviteToken, readInviteToken } from '@/features/invitations/pending-invite'
import { ApiRequestError } from '@/lib/api'
import { AuthLayout, FormError } from './auth-layout'
import { meQueryKey, useApi } from './auth-context'
import { teamSchema, type TeamValues } from './schemas'

// A new person either joins a team they were invited to, or names their own team and becomes its
// head coach.
export function WelcomePage() {
  const api = useApi()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const accept = useAcceptInvitation()
  const mine = useMyInvitations()
  const [failure, setFailure] = useState<string | null>(null)
  const [inviteNotice, setInviteNotice] = useState<string | null>(null)
  const [joining, setJoining] = useState(() => readInviteToken() !== null)
  // The remembered link works once; React runs effects twice in development.
  const started = useRef(false)
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<TeamValues>({ resolver: zodResolver(teamSchema) })

  async function joined(name: string) {
    toast.success(`You joined ${name}`)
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
        toast.success(`You joined ${result.team.name}`)
        await navigate({ to: '/dashboard' })
      } catch (error) {
        forgetInviteToken()
        setJoining(false)
        setInviteNotice(error instanceof ApiRequestError ? (INVITE_MESSAGES[error.code] ?? null) : null)
      }
    })()
  }, [accept, navigate])

  async function acceptInApp(id: string) {
    try {
      const result = await accept.mutateAsync({ invitationId: id })
      await joined(result.team.name)
    } catch (error) {
      setFailure(
        error instanceof ApiRequestError
          ? (INVITE_MESSAGES[error.code] ?? 'We could not join that team. Try again.')
          : 'We could not join that team. Try again.',
      )
    }
  }

  async function onSubmit(values: TeamValues) {
    setFailure(null)
    try {
      await api.post('/v1/coach/team', { name: values.name })
    } catch (error) {
      setFailure(
        error instanceof ApiRequestError && error.code === 'ALREADY_IN_TEAM'
          ? 'You already belong to a team.'
          : 'We could not create your team. Try again.',
      )
      return
    }
    await queryClient.invalidateQueries({ queryKey: meQueryKey })
    await navigate({ to: '/dashboard' })
  }

  if (joining) {
    return (
      <AuthLayout title="Joining your team" subtitle="One moment while we add you.">
        <p role="status" className="text-sm text-muted-foreground">
          Opening your invitation…
        </p>
      </AuthLayout>
    )
  }

  const invitations = mine.data?.invitations ?? []

  return (
    <AuthLayout
      title={invitations.length > 0 ? 'Join a team' : 'Name your team'}
      subtitle={
        invitations.length > 0
          ? 'You have been invited. Join the team, or start your own below.'
          : 'This is your gym or coaching business. You will be its head coach, and you can add coaches later.'
      }
    >
      <div className="space-y-5">
        <FormError>{inviteNotice}</FormError>
        {invitations.length > 0 ? (
          <ul className="space-y-2" aria-label="Your invitations">
            {invitations.map((invitation) => (
              <li key={invitation.id} className="flex items-center gap-3 rounded-xl bg-muted p-3">
                <div className="flex-1">
                  <p className="text-sm font-bold">{invitation.teamName}</p>
                  <p className="text-xs text-muted-foreground">Invited you to coach</p>
                </div>
                <Button
                  size="sm"
                  onClick={() => void acceptInApp(invitation.id)}
                  aria-label={`Join ${invitation.teamName}`}
                >
                  Join
                </Button>
              </li>
            ))}
          </ul>
        ) : null}
        <form onSubmit={(e) => void handleSubmit(onSubmit)(e)} noValidate className="space-y-4">
          <FormError>{failure}</FormError>
          {invitations.length > 0 ? <p className="text-sm font-bold">Or start your own team</p> : null}
          <TextField
            label="Team name"
            autoComplete="organization"
            placeholder="Iron Gym"
            error={errors.name?.message}
            {...register('name')}
          />
          <Button type="submit" className="w-full" disabled={isSubmitting}>
            {isSubmitting ? 'Creating…' : 'Create team'}
          </Button>
        </form>
      </div>
    </AuthLayout>
  )
}
