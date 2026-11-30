import { createFileRoute } from '@tanstack/react-router'

import { redirectIfSignedIn } from '@/features/auth/guards'
import { ForgotPage } from '@/features/auth/forgot-page'

export const Route = createFileRoute('/forgot')({
  beforeLoad: ({ context }) => redirectIfSignedIn(context),
  component: ForgotPage,
})
