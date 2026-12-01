import { screen } from '@testing-library/react'
import { axe } from 'vitest-axe'

import { createFakeAuth } from '@/test/fake-auth'
import { CLIENT_ID, serveClient } from '@/test/client-fixtures'
import { headCoach, mockMe, renderApp } from '@/test/render-app'

const signedIn = () => createFakeAuth({ accessToken: 'token', email: 'head@example.test' })

describe('clients routes', () => {
  it('shows the clients page at /clients', async () => {
    mockMe(headCoach)
    renderApp('/clients', signedIn())
    expect(await screen.findByRole('heading', { name: 'Clients' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Client summary' })).toBeInTheDocument()
  })

  it('shows the calendar placeholder inside the client page at /clients/<id>/calendar, with a way back', async () => {
    mockMe(headCoach)
    serveClient()
    const { container } = renderApp(`/clients/${CLIENT_ID}/calendar`, signedIn())
    expect(await screen.findByRole('heading', { name: 'Aisha Khan' })).toBeInTheDocument()
    expect(screen.getByText('Calendar is coming soon')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'All clients' })).toHaveAttribute('href', '/clients')
    expect(await axe(container)).toHaveNoViolations()
  })

  it('opens the Calendar tab at /clients/<id>', async () => {
    mockMe(headCoach)
    serveClient()
    renderApp(`/clients/${CLIENT_ID}`, signedIn())
    expect(await screen.findByText('Calendar is coming soon')).toBeInTheDocument()
  })
})
