import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { axe } from 'vitest-axe'

import { createFakeAuth } from '@/test/fake-auth'
import { API, coach, headCoach, mockMe, noTeam, renderApp } from '@/test/render-app'
import { server } from '@/test/server'

const signedIn = (email = 'person@example.test') => createFakeAuth({ accessToken: 'token', email })
const link = (name: string) => new RegExp(`^${name}`)

describe('guards', () => {
  it('sends a signed-out visitor to log in', async () => {
    renderApp('/dashboard', createFakeAuth())
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument()
  })

  it('sends a signed-in person with no team to wait for an invitation', async () => {
    mockMe(noTeam)
    renderApp('/dashboard', signedIn())
    expect(await screen.findByRole('heading', { name: 'Waiting for an invitation' })).toBeInTheDocument()
  })

  it('sends a signed-in person with no account to account setup', async () => {
    mockMe({ error: 'ACCOUNT_SETUP_REQUIRED', status: 409 })
    renderApp('/dashboard', signedIn())
    expect(await screen.findByRole('heading', { name: 'One more step' })).toBeInTheDocument()
  })

  it('redirects the root path to the dashboard', async () => {
    mockMe(headCoach)
    renderApp('/', signedIn())
    expect(await screen.findByRole('heading', { name: 'Needs attention' })).toBeInTheDocument()
  })

  it('shows a page-not-found message for an unknown address', async () => {
    mockMe(headCoach)
    renderApp('/no/such/page', signedIn())
    expect(await screen.findByText('Page not found')).toBeInTheDocument()
  })
})

describe('role-based UI', () => {
  it('shows a head coach every section and the first-visit steps', async () => {
    mockMe(headCoach)
    renderApp('/dashboard', signedIn())
    expect(await screen.findByRole('heading', { name: "Let's set up Iron Gym" })).toBeInTheDocument()
    const main = screen.getByRole('navigation', { name: 'Main' })
    for (const name of ['Dashboard', 'Clients', 'Coaches', 'Programs']) {
      expect(within(main).getByRole('link', { name: link(name) })).toBeInTheDocument()
    }
    expect(screen.getByRole('link', { name: 'Add coaches' })).toBeInTheDocument()
  })

  it('hides Coaches and the setup steps from a coach', async () => {
    mockMe(coach)
    renderApp('/dashboard', signedIn())
    expect(await screen.findByRole('heading', { name: 'Needs attention' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: link('Coaches') })).not.toBeInTheDocument()
    expect(screen.queryByText(/let's set up/i)).not.toBeInTheDocument()
  })

  it('keeps a coach out of /coaches', async () => {
    mockMe(coach)
    renderApp('/coaches', signedIn())
    expect(await screen.findByRole('heading', { name: 'Needs attention' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Your team' })).not.toBeInTheDocument()
  })

  it('lets the head coach open /coaches', async () => {
    mockMe(headCoach)
    server.use(
      http.get(`${API}/v1/coach/coaches`, () => HttpResponse.json({ coaches: [] })),
      http.get(`${API}/v1/coach/invitations`, () => HttpResponse.json({ invitations: [] })),
    )
    renderApp('/coaches', signedIn())
    expect(await screen.findByRole('heading', { name: 'Your team' })).toBeInTheDocument()
  })
})

describe('sidebar', () => {
  it('shows the team and the person\'s role, and the person\'s saved name', async () => {
    mockMe(headCoach, { settings: { displayName: 'Rahul Mehra' } })
    renderApp('/dashboard', signedIn())
    expect(await screen.findByRole('button', { name: /Iron Gym.*You're the head coach.*Switch team/ })).toHaveTextContent("You're the head coach")
    expect(await screen.findByRole('button', { name: /Rahul Mehra.*Account menu/ })).toBeInTheDocument()
  })

  it('shows a coach as a coach', async () => {
    mockMe(coach)
    renderApp('/dashboard', signedIn())
    expect(await screen.findByRole('button', { name: /Iron Gym.*Switch team/ })).toHaveTextContent("You're a coach")
  })

  it('shows the counts next to the tabs', async () => {
    mockMe(headCoach, { summary: { clients: 18, coaches: 3, programs: 14, needsAttention: 6 } })
    renderApp('/dashboard', signedIn())
    // the count follows the label, spoken as "(18)"; spacing is not part of what matters
    expect(await screen.findByRole('link', { name: /^Clients\s*\(18\)/ })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /^Coaches\s*\(3\)/ })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /^Programs\s*\(14\)/ })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /^Dashboard\s*\(6\)/ })).toBeInTheDocument()
  })

  it('lists the library', async () => {
    mockMe(headCoach)
    renderApp('/dashboard', signedIn())
    const library = await screen.findByRole('navigation', { name: 'Library' })
    for (const name of ['Exercises', 'Warm-ups and cool-downs', 'Conditioning']) {
      expect(within(library).getByRole('link', { name })).toBeInTheDocument()
    }
  })

  it('shows Check-in and intake forms and Messages as coming soon, doing nothing (not in the MVP, CW-D-19)', async () => {
    mockMe(headCoach)
    renderApp('/dashboard', signedIn())
    const library = await screen.findByRole('navigation', { name: 'Library' })
    const forms = within(library).getByRole('button', { name: 'Check-in and intake forms, coming soon' })
    expect(forms).toHaveAttribute('aria-disabled', 'true')
    const messages = screen.getByRole('button', { name: 'Messages, coming soon' })
    expect(messages).toHaveAttribute('aria-disabled', 'true')
    await userEvent.setup().hover(messages)
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Messages is coming soon')
  })

  it('opens a library page', async () => {
    mockMe(headCoach)
    renderApp('/library/exercises', signedIn())
    expect(await screen.findByRole('heading', { name: 'Exercises' })).toBeInTheDocument()
  })

  it('marks the current page in the menu', async () => {
    mockMe(headCoach)
    renderApp('/clients', signedIn())
    expect(await screen.findByRole('link', { name: link('Clients') })).toHaveAttribute('aria-current', 'page')
  })

  it('applies the theme saved in the person\'s settings', async () => {
    mockMe(headCoach, { settings: { theme: 'dark' } })
    renderApp('/dashboard', signedIn())
    await screen.findByRole('heading', { name: 'Needs attention' })
    await waitFor(() => expect(document.documentElement).toHaveClass('dark'))
  })

  it('opens the menu on a phone-sized screen', async () => {
    mockMe(headCoach)
    renderApp('/dashboard', signedIn())
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Open menu' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('link', { name: link('Clients') })).toBeInTheDocument()
    await user.click(within(dialog).getByRole('link', { name: link('Programs') }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(await screen.findByRole('heading', { name: 'Programs' })).toBeInTheDocument()
  })
})

describe('notifications', () => {
  const items = [
    { id: 'n1', kind: 'workout_finished', text: 'Rohan Sharma finished Week 2, Day 3', createdAt: '2026-11-25T08:30:00Z', read: false },
    { id: 'n2', kind: 'meal_logged', text: 'Meera Iyer logged lunch', createdAt: '2026-11-24T08:30:00Z', read: true },
  ]

  it('shows the unread count, lists items, opens one for details, and marks all as read', async () => {
    mockMe(headCoach, { summary: { unreadNotifications: 1 } })
    let read = false
    server.use(
      http.get(`${API}/v1/coach/notifications`, () => HttpResponse.json({ notifications: items.map((i) => ({ ...i, read: read || i.read })) })),
      http.post(`${API}/v1/coach/notifications/read-all`, () => {
        read = true
        return HttpResponse.json({ ok: true })
      }),
    )
    renderApp('/dashboard', signedIn())
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /Notifications/ }))
    const panel = await screen.findByRole('dialog', { name: 'Notifications' })
    const first = await within(panel).findByRole('button', { name: /Rohan Sharma/ })
    expect(first).toHaveAttribute('aria-expanded', 'false')
    await user.click(first)
    expect(first).toHaveAttribute('aria-expanded', 'true')
    expect(within(panel).getByText(/25 Nov 2026/)).toBeInTheDocument()
    await user.click(within(panel).getByRole('button', { name: 'Mark all as read' }))
    await waitFor(() => expect(within(panel).getByRole('button', { name: 'Mark all as read' })).toBeDisabled())
  })

  it('says when there is nothing new', async () => {
    mockMe(headCoach)
    server.use(http.get(`${API}/v1/coach/notifications`, () => HttpResponse.json({ notifications: [] })))
    renderApp('/dashboard', signedIn())
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /Notifications/ }))
    expect(await screen.findByText('You are all caught up')).toBeInTheDocument()
  })

  it('offers Retry when notifications cannot be loaded', async () => {
    mockMe(headCoach)
    server.use(http.get(`${API}/v1/coach/notifications`, () => new HttpResponse(null, { status: 500 })))
    renderApp('/dashboard', signedIn())
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /Notifications/ }))
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })
})

describe('shell', () => {
  it('logs out from the account menu and returns to the log-in page', async () => {
    mockMe(headCoach)
    const auth = signedIn()
    renderApp('/dashboard', auth)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /Account menu/ }))
    await user.click(await screen.findByRole('menuitem', { name: 'Log out' }))
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument()
    expect(auth.signOut).toHaveBeenCalled()
  })

  it('shows Retry when the server cannot be reached, and recovers when it can', async () => {
    let up = false
    server.use(http.get(`${API}/v1/coach/me`, () => (up ? HttpResponse.json(headCoach) : new HttpResponse(null, { status: 503 }))))
    mockMe(headCoach)
    // the "me" call above is registered last-first by msw: register the failing one after the defaults
    server.use(http.get(`${API}/v1/coach/me`, () => (up ? HttpResponse.json(headCoach) : new HttpResponse(null, { status: 503 }))))
    renderApp('/dashboard', signedIn())
    expect(await screen.findByText('We could not reach the server')).toBeInTheDocument()
    up = true
    await userEvent.setup().click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByRole('heading', { name: 'Needs attention' })).toBeInTheDocument()
  })

  it('has no accessibility violations', async () => {
    mockMe(headCoach)
    const { container } = renderApp('/dashboard', signedIn())
    await screen.findByRole('heading', { name: 'Needs attention' })
    expect(await axe(container)).toHaveNoViolations()
  })
})
