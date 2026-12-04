import { Outlet, createFileRoute, redirect, useRouter } from '@tanstack/react-router'

import { AppShell } from '@/components/app-shell'
import { ErrorState } from '@/components/page-states'
import { Button } from '@/components/ui/button'
import { loadMe, requireSession } from '@/features/auth/guards'

// Everything inside the app needs a signed-in person with an account and a team.
export const Route = createFileRoute('/_app')({
  beforeLoad: async ({ context }) => {
    await requireSession(context)
    const me = await loadMe(context)
    // The FitSphere admin has no team: their pages are under /gyms (CW-ADR-052).
    if (me.admin) throw redirect({ to: '/gyms' })
    if (!me.team) throw redirect({ to: '/welcome' })
    return { me, team: me.team }
  },
  component: () => (
    <AppShell>
      <Outlet />
    </AppShell>
  ),
  // When the server cannot be reached the person gets a way to try again, not a dead end.
  errorComponent: function AppError() {
    const router = useRouter()
    return (
      <main className="mx-auto max-w-lg space-y-3 p-8">
        <ErrorState title="We could not reach the server">Check your connection, then try again. Nothing you did was lost.</ErrorState>
        <Button onClick={() => void router.invalidate()}>Retry</Button>
      </main>
    )
  },
})
