import { createFileRoute } from '@tanstack/react-router'

import { CheckEmailPage } from '@/features/auth/check-email-page'

export const Route = createFileRoute('/check-email')({
  validateSearch: (search: Record<string, unknown>) => ({ email: typeof search.email === 'string' ? search.email : '' }),
  component: function CheckEmail() {
    const { email } = Route.useSearch()
    return <CheckEmailPage email={email} />
  },
})
