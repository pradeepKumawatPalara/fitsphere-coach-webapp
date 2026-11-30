import { Outlet, createRootRouteWithContext } from '@tanstack/react-router'

import { ErrorState } from '@/components/page-states'
import { Toaster } from '@/components/ui/sonner'
import type { RouterContext } from '@/router-context'

export const Route = createRootRouteWithContext<RouterContext>()({
  component: () => (
    <>
      <Outlet />
      <Toaster />
    </>
  ),
  errorComponent: ({ error }) => (
    <main className="mx-auto max-w-lg p-8">
      <ErrorState>{error instanceof Error ? 'Please reload the page.' : 'Please try again.'}</ErrorState>
    </main>
  ),
  notFoundComponent: () => (
    <main className="mx-auto max-w-lg p-8">
      <ErrorState title="Page not found">Check the address or go back to log in.</ErrorState>
    </main>
  ),
})
