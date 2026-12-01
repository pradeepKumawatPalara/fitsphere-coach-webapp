import { createFileRoute } from '@tanstack/react-router'

import { ClientSoonTab } from '@/features/clients/client-soon-tab'

// The sections of the client page that are not built yet (Progress, Targets, Food log, Goals, Training days,
// Equipment, Files). Calendar, Check-ins and notes, and Profile and settings have their own routes.
export const Route = createFileRoute('/_app/clients/$clientId/$tab')({
  component: function Soon() {
    const { tab } = Route.useParams()
    return <ClientSoonTab slug={tab} />
  },
})
