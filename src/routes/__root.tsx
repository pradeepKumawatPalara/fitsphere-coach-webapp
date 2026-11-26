import type { QueryClient } from '@tanstack/react-query'
import { Outlet, createRootRouteWithContext } from '@tanstack/react-router'

import { AppShell } from '@/components/app-shell'
import { ErrorState } from '@/components/page-states'

type RouterContext = { queryClient: QueryClient }

export const Route = createRootRouteWithContext<RouterContext>()({
  component: () => (
    <AppShell>
      <Outlet />
    </AppShell>
  ),
  errorComponent: ({ error }) => (
    <ErrorState>{error instanceof Error ? error.message : 'Please try again.'}</ErrorState>
  ),
  notFoundComponent: () => <ErrorState title="Page not found">Check the address or use the menu.</ErrorState>,
})
