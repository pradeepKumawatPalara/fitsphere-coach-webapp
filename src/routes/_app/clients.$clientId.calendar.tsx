import { createFileRoute } from '@tanstack/react-router'

import { ClientCalendar } from '@/features/calendar/client-calendar'

// The client page (header and tabs) comes from the parent route, clients.$clientId.tsx.
// The address follows CW-D-21 (calendar inside each client), which is still Proposed.
// `?workout=<id>` opens that workout's results drawer (task D07.1, the deep link).
export const Route = createFileRoute('/_app/clients/$clientId/calendar')({
  validateSearch: (search: Record<string, unknown>): { workout?: string } =>
    typeof search.workout === 'string' && search.workout !== '' ? { workout: search.workout } : {},
  component: function ClientCalendarRoute() {
    const { clientId } = Route.useParams()
    const { workout } = Route.useSearch()
    const navigate = Route.useNavigate()
    return (
      <ClientCalendar
        clientId={clientId}
        openWorkoutId={workout ?? null}
        onOpenWorkoutChange={(id) => void navigate({ search: id ? { workout: id } : {}, replace: true })}
      />
    )
  },
})
