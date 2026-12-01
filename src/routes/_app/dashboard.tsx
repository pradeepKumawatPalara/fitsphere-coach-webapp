import { createFileRoute } from '@tanstack/react-router'

import { DashboardPage } from '@/features/dashboard/dashboard-page'

export const Route = createFileRoute('/_app/dashboard')({
  component: function Dashboard() {
    const { team } = Route.useRouteContext()
    return <DashboardPage team={team} />
  },
})
