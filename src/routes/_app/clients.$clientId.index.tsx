import { createFileRoute, redirect } from '@tanstack/react-router'

// /clients/<id> opens the Calendar tab, the first section of the client page.
export const Route = createFileRoute('/_app/clients/$clientId/')({
  beforeLoad: ({ params }) => {
    throw redirect({ to: '/clients/$clientId/calendar', params: { clientId: params.clientId }, replace: true })
  },
})
