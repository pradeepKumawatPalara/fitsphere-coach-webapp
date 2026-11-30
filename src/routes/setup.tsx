import { createFileRoute } from '@tanstack/react-router'

import { requireSession } from '@/features/auth/guards'
import { SetupPage } from '@/features/auth/setup-page'

export const Route = createFileRoute('/setup')({
  beforeLoad: async ({ context }) => {
    await requireSession(context)
  },
  component: SetupPage,
})
