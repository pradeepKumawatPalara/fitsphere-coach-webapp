import { createFileRoute, redirect } from '@tanstack/react-router'

import { AcceptInvitePage } from '@/features/invitations/accept-invite-page'
import { rememberInviteToken } from '@/features/invitations/pending-invite'

export const Route = createFileRoute('/accept-invite')({
  validateSearch: (search: Record<string, unknown>): { token?: string } =>
    typeof search.token === 'string' && search.token.length > 0 ? { token: search.token } : {},
  beforeLoad: async ({ context, search }) => {
    // Signed out: keep the link, then open Create account with the invitation filled in (the email and
    // role come from the invitation). Joining happens after sign-up or log-in. Without a token there is
    // nothing to join, so it is the log-in screen.
    if (!(await context.auth.getSession())) {
      if (!search.token) throw redirect({ to: '/login' })
      rememberInviteToken(search.token)
      throw redirect({ to: '/signup', search: { invite: search.token } })
    }
  },
  component: function AcceptInvite() {
    const { token } = Route.useSearch()
    return <AcceptInvitePage token={token} />
  },
})
