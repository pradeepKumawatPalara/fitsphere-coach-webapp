import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider, createMemoryHistory, createRouter } from '@tanstack/react-router'
import { render, screen } from '@testing-library/react'
import { axe } from 'vitest-axe'

import { routeTree } from '@/routeTree.gen'

async function renderApp(path: string) {
  const queryClient = new QueryClient()
  const router = createRouter({
    routeTree,
    context: { queryClient },
    history: createMemoryHistory({ initialEntries: [path] }),
  })
  const view = render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  await screen.findByRole('navigation', { name: 'Main' })
  return view
}

describe('app shell', () => {
  it('redirects the root path to the dashboard and marks it as current', async () => {
    await renderApp('/')
    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Dashboard' })).toHaveAttribute('aria-current', 'page')
  })

  it('links to every main section', async () => {
    await renderApp('/clients')
    for (const name of ['Dashboard', 'Clients', 'Programs', 'Coaches']) {
      expect(screen.getByRole('link', { name })).toBeInTheDocument()
    }
  })

  it('has no accessibility violations', async () => {
    const { container } = await renderApp('/clients')
    await screen.findByRole('heading', { name: 'Clients' })
    expect(await axe(container)).toHaveNoViolations()
  })
})
