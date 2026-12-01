import { createFileRoute } from '@tanstack/react-router'

import { redirectIfSignedIn } from '@/features/auth/guards'
import { SignUpPage } from '@/features/auth/sign-up-page'

// `invite` is the token of an invitation link: with it the page shows Create account for that invitation.
export const Route = createFileRoute('/signup')({
  validateSearch: (search: Record<string, unknown>): { invite?: string } =>
    typeof search.invite === 'string' && search.invite.length > 0 ? { invite: search.invite } : {},
  beforeLoad: ({ context }) => redirectIfSignedIn(context),
  component: function SignUp() {
    const { invite } = Route.useSearch()
    return <SignUpPage invite={invite} />
  },
})
