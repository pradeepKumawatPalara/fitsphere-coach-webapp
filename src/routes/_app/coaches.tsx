import { createFileRoute, redirect } from '@tanstack/react-router'

import { CoachesPage } from '@/features/coaches/coaches-page'

// Head coach only. The page is hidden from a coach here, and the API refuses the same data with 403.
// `coach` in the address is the coach (or invitation) whose clients are open, so a refresh or a shared link keeps the split view.
export const Route = createFileRoute('/_app/coaches')({
  validateSearch: (search: Record<string, unknown>): { coach?: string } =>
    typeof search.coach === 'string' && search.coach !== '' ? { coach: search.coach } : {},
  beforeLoad: ({ context }) => {
    if (context.team.role !== 'head_coach') throw redirect({ to: '/dashboard' })
  },
  component: function Coaches() {
    const { team } = Route.useRouteContext()
    const { coach } = Route.useSearch()
    const navigate = Route.useNavigate()
    return <CoachesPage teamName={team.name} selected={coach} onSelect={(key) => void navigate({ search: key ? { coach: key } : {} })} />
  },
})
