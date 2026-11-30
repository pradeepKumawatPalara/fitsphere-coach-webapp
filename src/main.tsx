import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider, createRouter } from '@tanstack/react-router'

import { AuthProvider } from '@/features/auth/auth-provider'
import { ThemeProvider } from '@/features/theme/theme-provider'
import { createSupabaseAuthService } from '@/features/auth/auth-service'
import { loadEnv } from '@/lib/env'
import { routeTree } from './routeTree.gen'
import './styles/index.css'

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, retry: 1 } },
})
const auth = createSupabaseAuthService()

const router = createRouter({ routeTree, context: { queryClient, auth } })

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}

const rootElement = document.getElementById('root')
if (!rootElement) throw new Error('Root element #root not found')
const root = createRoot(rootElement)

try {
  loadEnv()
  root.render(
    <StrictMode>
      <ThemeProvider>
        <QueryClientProvider client={queryClient}>
          <AuthProvider service={auth}>
            <RouterProvider router={router} />
          </AuthProvider>
        </QueryClientProvider>
      </ThemeProvider>
    </StrictMode>,
  )
} catch (error) {
  const message = error instanceof Error ? error.message : 'The app could not start.'
  root.render(
    <main className="mx-auto max-w-lg p-8">
      <h1 className="text-xl font-bold">FitSphere Coach could not start</h1>
      <p className="mt-2 text-muted-foreground" role="alert">
        {message}
      </p>
    </main>,
  )
}
