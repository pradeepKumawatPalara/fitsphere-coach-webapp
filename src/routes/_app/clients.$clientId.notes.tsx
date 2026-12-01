import { createFileRoute } from '@tanstack/react-router'

import { ClientNotesTab } from '@/features/clients/client-notes-tab'

export const Route = createFileRoute('/_app/clients/$clientId/notes')({
  component: function Notes() {
    const { clientId } = Route.useParams()
    return <ClientNotesTab clientId={clientId} />
  },
})
