import { createFileRoute, redirect } from '@tanstack/react-router'

import { AcceptInvitePage } from '@/features/invitations/accept-invite-page'
import { rememberInviteToken } from '@/features/invitations/pending-invite'

export const Route = createFileRoute('/accept-invite')({
  validateSearch: (search: Record<string, unknown>): { token?: string } =>
    typeof search.token === 'string' && search.token.length > 0 ? { token: search.token } : {},
  beforeLoad: async ({ context, search }) => {
    // Signed out: keep the link through log-in or sign-up, then the welcome page joins the team.
    if (!(await context.auth.getSession())) {
      if (search.token) rememberInviteToken(search.token)
      throw redirect({ to: '/login' })
    }
  },
  component: function AcceptInvite() {
    const { token } = Route.useSearch()
    return <AcceptInvitePage token={token} />
  },
})
