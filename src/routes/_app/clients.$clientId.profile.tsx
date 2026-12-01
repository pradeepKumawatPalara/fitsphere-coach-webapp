import { createFileRoute } from '@tanstack/react-router'

import { ClientProfileTab } from '@/features/clients/client-profile-tab'

export const Route = createFileRoute('/_app/clients/$clientId/profile')({
  component: function Profile() {
    const { clientId } = Route.useParams()
    return <ClientProfileTab clientId={clientId} />
  },
})
