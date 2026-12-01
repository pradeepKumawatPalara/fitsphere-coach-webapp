import { createFileRoute } from '@tanstack/react-router'

import { ClientCalendarPlaceholder } from '@/features/calendar/client-calendar-placeholder'

// The client page (header and tabs) comes from the parent route, clients.$clientId.tsx.
export const Route = createFileRoute('/_app/clients/$clientId/calendar')({
  component: () => <ClientCalendarPlaceholder />,
})
