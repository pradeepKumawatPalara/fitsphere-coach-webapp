import { createFileRoute } from '@tanstack/react-router'

import { redirectIfSignedIn } from '@/features/auth/guards'
import { SignUpPage } from '@/features/auth/sign-up-page'

export const Route = createFileRoute('/signup')({
  beforeLoad: ({ context }) => redirectIfSignedIn(context),
  component: SignUpPage,
})
