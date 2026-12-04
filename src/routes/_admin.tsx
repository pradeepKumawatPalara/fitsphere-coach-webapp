import { Outlet, createFileRoute, redirect, useRouter } from '@tanstack/react-router'

import { ErrorState } from '@/components/page-states'
import { Button } from '@/components/ui/button'
import { loadMe, requireSession } from '@/features/auth/guards'
import { AdminShell } from '@/features/gyms/admin-shell'

// The FitSphere admin's pages (CW-ADR-052). Anyone else goes to the coach app; the API refuses them too.
export const Route = createFileRoute('/_admin')({
  beforeLoad: async ({ context }) => {
    await requireSession(context)
    const me = await loadMe(context)
    if (!me.admin) throw redirect({ to: '/dashboard' })
    return { me }
  },
  component: () => (
    <AdminShell>
      <Outlet />
    </AdminShell>
  ),
  errorComponent: function AdminError() {
    const router = useRouter()
    return (
      <main className="mx-auto max-w-lg space-y-3 p-8">
        <ErrorState title="We could not reach the server">Check your connection, then try again. Nothing you did was lost.</ErrorState>
        <Button onClick={() => void router.invalidate()}>Retry</Button>
      </main>
    )
  },
})
