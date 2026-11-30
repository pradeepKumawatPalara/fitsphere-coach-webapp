import { createFileRoute } from '@tanstack/react-router'

import { redirectIfSignedIn } from '@/features/auth/guards'
import { LoginPage } from '@/features/auth/login-page'

export const Route = createFileRoute('/login')({
  validateSearch: (search: Record<string, unknown>): { reset?: boolean } =>
    search.reset === true || search.reset === 'true' ? { reset: true } : {},
  beforeLoad: ({ context }) => redirectIfSignedIn(context),
  component: function Login() {
    const { reset } = Route.useSearch()
    return <LoginPage justReset={reset === true} />
  },
})
