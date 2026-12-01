import { createFileRoute } from '@tanstack/react-router'

import { ClientsContainer } from '@/features/clients/clients-container'

export const Route = createFileRoute('/_app/clients/')({
  component: function Clients() {
    const navigate = Route.useNavigate()
    return (
      <ClientsContainer
        onOpenClient={(client) => void navigate({ to: '/clients/$clientId/calendar', params: { clientId: client.id } })}
        onOpenProfile={(client) => void navigate({ to: '/clients/$clientId/profile', params: { clientId: client.id } })}
      />
    )
  },
})
