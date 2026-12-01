import { screen } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { axe } from 'vitest-axe'

import { createFakeAuth } from '@/test/fake-auth'
import { CLIENT_ID, serveClient } from '@/test/client-fixtures'
import { API, headCoach, mockMe, renderApp } from '@/test/render-app'
import { server } from '@/test/server'

const emptyCalendar = () =>
  server.use(
    http.get(`${API}/v1/coach/clients/${CLIENT_ID}/calendar`, () =>
      HttpResponse.json({ from: '2026-11-09', to: '2026-12-06', today: '2026-11-27', timeZone: 'Asia/Kolkata', activities: [], trainings: [] }),
    ),
  )

const signedIn = () => createFakeAuth({ accessToken: 'token', email: 'head@example.test' })

describe('clients routes', () => {
  it('shows the clients page at /clients', async () => {
    mockMe(headCoach)
    renderApp('/clients', signedIn())
    expect(await screen.findByRole('heading', { name: 'Clients' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Client summary' })).toBeInTheDocument()
  })

  it('shows the calendar inside the client page at /clients/<id>/calendar, with a way back', async () => {
    mockMe(headCoach)
    serveClient()
    emptyCalendar()
    const { container } = renderApp(`/clients/${CLIENT_ID}/calendar`, signedIn())
    expect(await screen.findByRole('heading', { name: 'Aisha Khan' })).toBeInTheDocument()
    expect(await screen.findByRole('region', { name: 'Week of 23 – 29 Nov' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'All clients' })).toHaveAttribute('href', '/clients')
    expect(await axe(container)).toHaveNoViolations()
  })

  it('opens the Calendar tab at /clients/<id>', async () => {
    mockMe(headCoach)
    serveClient()
    emptyCalendar()
    renderApp(`/clients/${CLIENT_ID}`, signedIn())
    expect(await screen.findByRole('region', { name: 'Week of 23 – 29 Nov' })).toBeInTheDocument()
  })
})
