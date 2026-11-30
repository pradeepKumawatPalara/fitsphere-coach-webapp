import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'

import type { Me } from '@/lib/api'
import { createFakeAuth } from '@/test/fake-auth'
import { API, coach, mockMe, noTeam, renderApp } from '@/test/render-app'
import { server } from '@/test/server'
import { readInviteToken, rememberInviteToken } from './pending-invite'

const TOKEN = 'a-valid-looking-invitation-token-1234567890'
const signedIn = (email = 'priya@example.test') => createFakeAuth({ accessToken: 'token', email })

/** A "me" that turns into a coach on Iron Gym once the invitation is accepted. */
function mockAcceptance(reply: 'ok' | { code: string; status: number }) {
  let joined = false
  const accepted: unknown[] = []
  mockMe(noTeam)
  server.use(
    http.get(`${API}/v1/coach/me`, () => HttpResponse.json((joined ? coach : noTeam) satisfies Me)),
    http.post(`${API}/v1/coach/invitations/accept`, async ({ request }) => {
      accepted.push(await request.json())
      if (reply !== 'ok') return HttpResponse.json({ error: { code: reply.code, message: 'x' } }, { status: reply.status })
      joined = true
      return HttpResponse.json({ team: { id: 'g1', name: 'Iron Gym', role: 'coach' } })
    }),
  )
  return accepted
}

describe('the link in the invitation email', () => {
  it('joins the team and opens the dashboard when the person is signed in', async () => {
    const accepted = mockAcceptance('ok')
    renderApp(`/accept-invite?token=${TOKEN}`, signedIn())
    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument()
    expect(accepted).toEqual([{ token: TOKEN }])
    expect(await screen.findByText('You joined Iron Gym')).toBeInTheDocument()
    expect(readInviteToken()).toBeNull()
  })

  it('keeps the link through log-in and joins right after', async () => {
    const accepted = mockAcceptance('ok')
    const auth = createFakeAuth()
    renderApp(`/accept-invite?token=${TOKEN}`, auth)
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument()
    expect(readInviteToken()).toBe(TOKEN)

    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Email'), 'priya@example.test')
    await user.type(screen.getByLabelText('Password'), 'longenough1')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument()
    expect(accepted).toEqual([{ token: TOKEN }])
    expect(readInviteToken()).toBeNull()
  })

  it.each([
    ['INVITE_INVALID', 400, 'This invitation is not valid.'],
    ['INVITE_EXPIRED', 410, 'This invitation has expired. Ask your head coach to send a new one.'],
    ['ALREADY_IN_TEAM', 409, 'You already belong to a team'],
  ])('explains %s', async (code, status, message) => {
    mockAcceptance({ code, status })
    renderApp(`/accept-invite?token=${TOKEN}`, signedIn())
    expect(await screen.findByRole('heading', { name: 'We could not open this invitation' })).toBeInTheDocument()
    expect(screen.getByText(new RegExp(message.replace(/[.?]/g, '\\$&')))).toBeInTheDocument()
    expect(readInviteToken()).toBeNull()
  })

  it('treats a link with no token as not valid', async () => {
    mockAcceptance('ok')
    renderApp('/accept-invite', signedIn())
    expect(await screen.findByRole('heading', { name: 'We could not open this invitation' })).toBeInTheDocument()
  })

  it('finishes account setup first when the person has no FitSphere account yet', async () => {
    mockAcceptance({ code: 'ACCOUNT_SETUP_REQUIRED', status: 409 })
    renderApp(`/accept-invite?token=${TOKEN}`, signedIn())
    expect(await screen.findByRole('heading', { name: 'One more step' })).toBeInTheDocument()
    expect(readInviteToken()).toBe(TOKEN)
  })
})

describe('the welcome page for a new person', () => {
  it('joins from a link remembered before sign-up', async () => {
    rememberInviteToken(TOKEN)
    const accepted = mockAcceptance('ok')
    renderApp('/welcome', signedIn())
    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument()
    expect(accepted).toEqual([{ token: TOKEN }])
  })

  it('falls back to naming a team, with the reason, when the remembered link no longer works', async () => {
    rememberInviteToken(TOKEN)
    mockAcceptance({ code: 'INVITE_EXPIRED', status: 410 })
    renderApp('/welcome', signedIn())
    expect(await screen.findByRole('alert')).toHaveTextContent('This invitation has expired')
    expect(screen.getByLabelText('Team name')).toBeInTheDocument()
    expect(readInviteToken()).toBeNull()
  })

  it('shows an invitation waiting in the app, and joins it by id', async () => {
    const accepted = mockAcceptance('ok')
    server.use(
      http.get(`${API}/v1/coach/invitations/mine`, () =>
        HttpResponse.json({ invitations: [{ id: 'inv-1', teamName: 'Iron Gym', role: 'coach', expiresAt: new Date(Date.now() + 86_400_000).toISOString() }] }),
      ),
    )
    renderApp('/welcome', signedIn())
    expect(await screen.findByRole('heading', { name: 'Join a team' })).toBeInTheDocument()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Join Iron Gym' }))
    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument()
    expect(accepted).toEqual([{ invitationId: 'inv-1' }])
  })

  it('shows why joining failed, and still lets the person start their own team', async () => {
    mockAcceptance({ code: 'ALREADY_IN_TEAM', status: 409 })
    server.use(
      http.get(`${API}/v1/coach/invitations/mine`, () =>
        HttpResponse.json({ invitations: [{ id: 'inv-1', teamName: 'Iron Gym', role: 'coach', expiresAt: new Date(Date.now() + 86_400_000).toISOString() }] }),
      ),
    )
    renderApp('/welcome', signedIn())
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Join Iron Gym' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('You already belong to a team')
    await waitFor(() => expect(screen.getByLabelText('Team name')).toBeInTheDocument())
  })

  it('names a team when there is no invitation', async () => {
    mockAcceptance('ok')
    renderApp('/welcome', signedIn())
    expect(await screen.findByRole('heading', { name: 'Name your team' })).toBeInTheDocument()
  })
})
