import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider, createMemoryHistory, createRouter } from '@tanstack/react-router'
import { render } from '@testing-library/react'
import { http, HttpResponse } from 'msw'

import { AuthProvider } from '@/features/auth/auth-provider'
import type { AuthService } from '@/features/auth/auth-service'
import { ThemeProvider } from '@/features/theme/theme-provider'
import type { Me, Settings, Summary } from '@/lib/api'
import { routeTree } from '@/routeTree.gen'
import { server } from './server'

export const API = 'https://coach-api.test'

export const defaultSummary: Summary = { clients: 0, coaches: 1, programs: 0, needsAttention: 0, unreadNotifications: 0 }
export const defaultSettings: Settings = {
  email: 'head@example.test',
  displayName: null,
  theme: 'system',
  weightUnit: 'kg',
  timeZone: 'Asia/Kolkata',
  photoUrl: null,
}

type Extras = { summary?: Partial<Summary>; settings?: Partial<Settings> }

/** Answers the calls every screen inside the app makes: who is signed in, the menu numbers, the settings. */
export function mockMe(reply: Me | { error: string; status: number }, extras: Extras = {}) {
  server.use(
    http.get(`${API}/v1/coach/me`, () =>
      'error' in reply
        ? HttpResponse.json({ error: { code: reply.error, message: 'x' } }, { status: reply.status })
        : HttpResponse.json(reply),
    ),
    http.get(`${API}/v1/coach/summary`, () => HttpResponse.json({ ...defaultSummary, ...extras.summary })),
    http.get(`${API}/v1/coach/settings`, () => HttpResponse.json({ ...defaultSettings, ...extras.settings })),
    http.get(`${API}/v1/coach/invitations/mine`, () => HttpResponse.json({ invitations: [] })),
  )
}

export const headCoach: Me = {
  user: { id: 'u1', email: 'head@example.test', onboardedAt: null },
  team: { id: 'g1', name: 'Iron Gym', role: 'head_coach' },
  admin: false,
}
export const coach: Me = { ...headCoach, user: { id: 'u2', email: 'coach@example.test', onboardedAt: null }, team: { id: 'g1', name: 'Iron Gym', role: 'coach' } }
export const noTeam: Me = { user: { id: 'u3', email: 'new@example.test', onboardedAt: null }, team: null, admin: false }

/** Renders the whole app at a path, with a fake sign-in service and a fresh query cache. */
export function renderApp(path: string, auth: AuthService) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createRouter({
    routeTree,
    context: { queryClient, auth },
    history: createMemoryHistory({ initialEntries: [path] }),
  })
  const view = render(
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <AuthProvider service={auth}>
          <RouterProvider router={router} />
        </AuthProvider>
      </QueryClientProvider>
    </ThemeProvider>,
  )
  return { ...view, router, queryClient }
}
