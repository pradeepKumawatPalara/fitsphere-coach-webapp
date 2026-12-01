import { createFileRoute } from '@tanstack/react-router'

import { ClientCalendar } from '@/features/calendar/client-calendar'

// The client page (header and tabs) comes from the parent route, clients.$clientId.tsx.
// The address follows CW-D-21 (calendar inside each client), which is still Proposed.
export const Route = createFileRoute('/_app/clients/$clientId/calendar')({
  component: function ClientCalendarRoute() {
    const { clientId } = Route.useParams()
    return <ClientCalendar clientId={clientId} />
  },
})
