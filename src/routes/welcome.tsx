import { createFileRoute, redirect } from '@tanstack/react-router'

import { loadMe, requireSession } from '@/features/auth/guards'
import { WelcomePage } from '@/features/auth/welcome-page'

export const Route = createFileRoute('/welcome')({
  beforeLoad: async ({ context }) => {
    await requireSession(context)
    const me = await loadMe(context)
    if (me.admin) throw redirect({ to: '/gyms' })
    if (me.team) throw redirect({ to: '/dashboard' })
  },
  component: WelcomePage,
})
