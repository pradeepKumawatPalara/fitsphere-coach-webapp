import { createFileRoute } from '@tanstack/react-router'

import { VerifiedPage } from '@/features/auth/verified-page'

export const Route = createFileRoute('/verified')({
  validateSearch: (search: Record<string, unknown>): { code?: string } =>
    typeof search.code === 'string' && search.code.length > 0 ? { code: search.code } : {},
  component: function Verified() {
    const { code } = Route.useSearch()
    return <VerifiedPage code={code} />
  },
})
