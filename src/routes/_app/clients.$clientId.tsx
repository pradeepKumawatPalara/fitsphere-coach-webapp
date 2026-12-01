import { createFileRoute, Outlet } from '@tanstack/react-router'

import { ClientPage } from '@/features/clients/client-page'

// /clients/<id>: the client page. The header and tabs are here; each tab is a child route.
export const Route = createFileRoute('/_app/clients/$clientId')({
  component: function ClientPageRoute() {
    const { clientId } = Route.useParams()
    return (
      <ClientPage clientId={clientId}>
        <Outlet />
      </ClientPage>
    )
  },
})
