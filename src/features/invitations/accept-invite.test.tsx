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

/** What the public preview route answers for the test link. */
function mockPreview(reply: 'ok' | { code: string; status: number } = 'ok') {
  server.use(
    http.get(`${API}/v1/coach/invitations/preview`, () =>
      reply === 'ok'
        ? HttpResponse.json({ gymName: 'Iron Gym', invitedName: 'Priya Nair', email: 'priya@example.test', role: 'coach' })
        : HttpResponse.json({ error: { code: reply.code, message: 'x' } }, { status: reply.status }),
    ),
  )
}

describe('the link in the invitation email', () => {
  it('joins the team and opens the dashboard when the person is signed in', async () => {
    const accepted = mockAcceptance('ok')
    renderApp(`/accept-invite?token=${TOKEN}`, signedIn())
    expect(await screen.findByRole('heading', { name: 'Needs attention' })).toBeInTheDocument()
    expect(accepted).toEqual([{ token: TOKEN }])
    // The toast appears after the redirect; allow for a slow full-suite run.
    expect(await screen.findByText('You joined Iron Gym', undefined, { timeout: 4000 })).toBeInTheDocument()
    expect(readInviteToken()).toBeNull()
  })

  it('keeps the link through log-in and joins right after', async () => {
    const accepted = mockAcceptance('ok')
    mockPreview()
    const auth = createFakeAuth()
    renderApp(`/accept-invite?token=${TOKEN}`, auth)
    // an invited person who already has an account uses the Sign in link on the Create account screen
    const user = userEvent.setup()
    await user.click(await screen.findByRole('link', { name: 'Sign in' }))
    expect(await screen.findByRole('heading', { name: 'Welcome back' })).toBeInTheDocument()
    expect(readInviteToken()).toBe(TOKEN)

    await user.type(screen.getByLabelText('Email'), 'priya@example.test')
    await user.type(screen.getByLabelText('Password'), 'longenough1')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByRole('heading', { name: 'Needs attention' })).toBeInTheDocument()
    expect(accepted).toEqual([{ token: TOKEN }])
    expect(readInviteToken()).toBeNull()
  })

  it('opens Create account for that invitation: email filled and locked, no role to choose, no gym name', async () => {
    mockPreview()
    renderApp(`/accept-invite?token=${TOKEN}`, createFakeAuth())
    expect(await screen.findByRole('heading', { name: 'Join Iron Gym' })).toBeInTheDocument()
    const email = screen.getByLabelText('Work email')
    expect(email).toHaveValue('priya@example.test')
    expect(email).toHaveAttribute('readonly')
    expect(screen.getByLabelText('Full name')).toHaveValue('Priya Nair')
    expect(screen.queryByRole('radio', { name: /Head coach/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('radio', { name: /^Coach/ })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Gym or business name')).not.toBeInTheDocument()
    expect(screen.getByText(/You are joining Iron Gym as a coach/)).toBeInTheDocument()
    expect(screen.getByText(/with the email your head coach invited/)).toBeInTheDocument()
    expect(readInviteToken()).toBe(TOKEN)
  })

  it('signs up with the invited email and keeps the link for after the email is confirmed', async () => {
    mockPreview()
    const auth = createFakeAuth()
    renderApp(`/accept-invite?token=${TOKEN}`, auth)
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Password'), 'longenough1')
    await user.click(screen.getByLabelText(/18 years old/i))
    await user.click(screen.getByLabelText(/terms of use/i))
    await user.click(screen.getByRole('button', { name: 'Join Iron Gym' }))
    await waitFor(() => expect(auth.signUp).toHaveBeenCalledWith('priya@example.test', 'longenough1'))
    expect(readInviteToken()).toBe(TOKEN)
  })

  it('says so when the link in the address does not work, instead of showing a form', async () => {
    mockPreview({ code: 'INVITE_EXPIRED', status: 410 })
    renderApp(`/accept-invite?token=${TOKEN}`, createFakeAuth())
    expect(await screen.findByRole('heading', { name: 'We could not open this invitation' })).toBeInTheDocument()
    expect(screen.getByText(/This invitation has expired/)).toBeInTheDocument()
    expect(screen.queryByLabelText('Work email')).not.toBeInTheDocument()
  })

  it('says FitSphere invited a head coach when the invitation is for the head coach (CW-ADR-052)', async () => {
    server.use(
      http.get(`${API}/v1/coach/invitations/preview`, () =>
        HttpResponse.json({ gymName: 'Iron Gym', invitedName: 'Priya Nair', email: 'priya@example.test', role: 'head_coach' }),
      ),
    )
    renderApp(`/accept-invite?token=${TOKEN}`, createFakeAuth())
    expect(await screen.findByRole('heading', { name: 'Join Iron Gym' })).toBeInTheDocument()
    expect(screen.getByText(/You are joining Iron Gym as the head coach\. Create your account with the email FitSphere invited/)).toBeInTheDocument()
  })

  it('shows the plain sign-up form, with no role choice, when there is no invitation', async () => {
    renderApp('/signup', createFakeAuth())
    expect(await screen.findByRole('heading', { name: 'Create your account' })).toBeInTheDocument()
    expect(screen.queryByRole('radio')).not.toBeInTheDocument()
  })

  it.each([
    ['INVITE_INVALID', 400, 'This invitation is not valid.'],
    ['INVITE_EXPIRED', 410, 'This invitation has expired. Ask your head coach to send a new one.'],
    ['ALREADY_IN_TEAM', 409, 'You already belong to a gym'],
    ['MEMBER_OF_ANOTHER_GYM', 409, 'You already belong to a gym'],
    ['HEAD_COACH_TAKEN', 409, 'This gym already has a head coach.'],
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
    expect(await screen.findByRole('heading', { name: 'Needs attention' })).toBeInTheDocument()
    expect(accepted).toEqual([{ token: TOKEN }])
  })

  it('falls back to waiting for an invitation, with the reason, when the remembered link no longer works', async () => {
    rememberInviteToken(TOKEN)
    mockAcceptance({ code: 'INVITE_EXPIRED', status: 410 })
    renderApp('/welcome', signedIn())
    expect(await screen.findByRole('alert')).toHaveTextContent('This invitation has expired')
    expect(screen.getByRole('heading', { name: 'Waiting for an invitation' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Team name')).not.toBeInTheDocument()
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
    expect(await screen.findByRole('heading', { name: 'Join your gym' })).toBeInTheDocument()
    expect(screen.getByText('Invited you to join as a coach')).toBeInTheDocument()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Join Iron Gym' }))
    expect(await screen.findByRole('heading', { name: 'Needs attention' })).toBeInTheDocument()
    expect(accepted).toEqual([{ invitationId: 'inv-1' }])
  })

  it('shows why joining failed, and does not offer to start a team instead', async () => {
    mockAcceptance({ code: 'ALREADY_IN_TEAM', status: 409 })
    server.use(
      http.get(`${API}/v1/coach/invitations/mine`, () =>
        HttpResponse.json({ invitations: [{ id: 'inv-1', teamName: 'Iron Gym', role: 'coach', expiresAt: new Date(Date.now() + 86_400_000).toISOString() }] }),
      ),
    )
    renderApp('/welcome', signedIn())
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Join Iron Gym' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('You already belong to a gym')
    expect(screen.queryByLabelText('Team name')).not.toBeInTheDocument()
  })

  it('waits for an invitation when there is none', async () => {
    mockAcceptance('ok')
    renderApp('/welcome', signedIn())
    expect(await screen.findByRole('heading', { name: 'Waiting for an invitation' })).toBeInTheDocument()
  })
})
