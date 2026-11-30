import { createFileRoute } from '@tanstack/react-router'

import { ResetPage } from '@/features/auth/reset-page'

export const Route = createFileRoute('/reset')({
  validateSearch: (search: Record<string, unknown>): { code?: string } =>
    typeof search.code === 'string' && search.code.length > 0 ? { code: search.code } : {},
  component: function Reset() {
    const { code } = Route.useSearch()
    return <ResetPage code={code} />
  },
})
