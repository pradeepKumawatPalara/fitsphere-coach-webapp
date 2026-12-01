import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { vi } from 'vitest'
import { axe } from 'vitest-axe'

import type { CoachMember, Invitation } from '@/lib/api'
import { createFakeAuth } from '@/test/fake-auth'
import { API, headCoach, mockMe, renderApp } from '@/test/render-app'
import { server } from '@/test/server'

const head: CoachMember = { id: 'm1', userId: 'u1', role: 'head_coach', status: 'active', displayName: 'Rahul Mehra', email: 'head@example.test', clientCount: 0 }
const arjun: CoachMember = { id: 'm2', userId: 'u2', role: 'coach', status: 'active', displayName: null, email: 'arjun@example.test', clientCount: 5 }
const days = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString()
const pendingInvite: Invitation = {
  id: 'i1',
  email: 'priya.nair@example.test',
  invitedName: 'Priya Nair',
  role: 'coach',
  status: 'pending',
  sentAt: days(-1),
  expiresAt: days(6),
  resendCount: 0,
}
const expiredInvite: Invitation = { ...pendingInvite, id: 'i2', email: 'late@example.test', invitedName: 'Late Person', status: 'expired', expiresAt: days(-1) }

const signedIn = () => createFakeAuth({ accessToken: 'token', email: 'head@example.test' })

async function openCoaches(people: CoachMember[] = [head, arjun], invitations: Invitation[] = []) {
  mockMe(headCoach)
  let list = invitations
  const calls: Array<{ url: string; body: unknown }> = []
  server.use(
    http.get(`${API}/v1/coach/coaches`, () => HttpResponse.json({ coaches: people })),
    http.get(`${API}/v1/coach/invitations`, () => HttpResponse.json({ invitations: list })),
  )
  renderApp('/coaches', signedIn())
  await screen.findByRole('heading', { name: 'Your team' })
  return {
    calls,
    setInvitations: (next: Invitation[]) => {
      list = next
    },
  }
}

async function fillAndSend(first: string, last: string, email: string) {
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'Add coach' }))
  const dialog = await screen.findByRole('dialog', { name: 'Add coach' })
  if (first) await user.type(within(dialog).getByLabelText('First name'), first)
  if (last) await user.type(within(dialog).getByLabelText('Last name'), last)
  if (email) await user.type(within(dialog).getByLabelText('Email'), email)
  await user.click(within(dialog).getByRole('button', { name: 'Send invite' }))
  return { user, dialog }
}

describe('the team list', () => {
  it('shows the people, their roles, and how many invites wait', async () => {
    await openCoaches([head, arjun], [pendingInvite])
    expect(screen.getByText(/2 coaches and 1 invite at Iron Gym/)).toBeInTheDocument()
    const team = screen.getByRole('list', { name: 'Coaches' })
    expect(within(team).getByText('Rahul Mehra (you)')).toBeInTheDocument()
    expect(within(team).getByText('Head coach')).toBeInTheDocument()
    // a coach with no name set shows their email
    expect(within(team).getAllByText('arjun@example.test').length).toBeGreaterThan(0)
    expect(within(team).getByText('Coach')).toBeInTheDocument()
  })

  it('shows pending and expired invitations as rows in the list, marked Invited or Expired', async () => {
    await openCoaches([head], [pendingInvite, expiredInvite])
    const team = screen.getByRole('list', { name: 'Coaches' })
    expect(within(team).getByText('Invited')).toBeInTheDocument()
    expect(within(team).getByText('Invite sent 1 days ago')).toBeInTheDocument()
    expect(within(team).getByText('Expired')).toBeInTheDocument()
    expect(within(team).getByText('Invitation expired')).toBeInTheDocument()
  })

  it('shows the client count per coach, the total, and a dash where the numbers are not decided yet', async () => {
    await openCoaches([head, arjun], [])
    const team = screen.getByRole('list', { name: 'Coaches' })
    expect(within(team).getByText('5 clients')).toBeInTheDocument()
    expect(within(team).getByText('0 clients')).toBeInTheDocument()
    expect(screen.getByText('Clients, all coaches').parentElement).toHaveTextContent('5')
    expect(within(team).getAllByLabelText('Not available yet').length).toBeGreaterThan(0)
  })

  it('offers Retry when the team cannot be loaded', async () => {
    mockMe(headCoach)
    server.use(http.get(`${API}/v1/coach/coaches`, () => new HttpResponse(null, { status: 500 })), http.get(`${API}/v1/coach/invitations`, () => HttpResponse.json({ invitations: [] })))
    renderApp('/coaches', signedIn())
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })

  it('has no accessibility violations, with the Add coach modal open', async () => {
    await openCoaches([head, arjun], [pendingInvite])
    await userEvent.setup().click(screen.getByRole('button', { name: 'Add coach' }))
    const dialog = await screen.findByRole('dialog', { name: 'Add coach' })
    expect(await axe(dialog)).toHaveNoViolations()
  })
})

describe('Add coach', () => {
  it('needs a first name, last name and a valid email', async () => {
    await openCoaches()
    const { dialog } = await fillAndSend('', '', 'not-an-email')
    expect(await within(dialog).findByText('Enter a first name.')).toBeInTheDocument()
    expect(within(dialog).getByText('Enter a last name.')).toBeInTheDocument()
    expect(within(dialog).getByText('Enter a valid email address.')).toBeInTheDocument()
  })

  it('sends the invitation as a coach, closes, and shows a confirmation', async () => {
    await openCoaches()
    let body: unknown
    server.use(
      http.post(`${API}/v1/coach/invitations`, async ({ request }) => {
        body = await request.json()
        return HttpResponse.json({ invitation: { ...pendingInvite, email: 'priya.nair@example.test' }, delivery: 'email' }, { status: 201 })
      }),
    )
    await fillAndSend('Priya', 'Nair', 'Priya.Nair@Example.test')
    expect(await screen.findByText('Invitation sent to priya.nair@example.test')).toBeInTheDocument()
    expect(body).toEqual({ firstName: 'Priya', lastName: 'Nair', email: 'priya.nair@example.test', role: 'coach' })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Add coach' })).not.toBeInTheDocument())
  })

  it('hands over the link to copy when no email service is set up', async () => {
    await openCoaches()
    server.use(
      http.post(`${API}/v1/coach/invitations`, () =>
        HttpResponse.json({ invitation: pendingInvite, delivery: 'link', inviteLink: 'https://coach.example.test/accept-invite?token=abc' }, { status: 201 }),
      ),
    )
    const { user } = await fillAndSend('Priya', 'Nair', 'priya.nair@example.test')
    expect(await screen.findByText(/Email is not set up yet/)).toBeInTheDocument()
    expect(screen.getByLabelText('Invitation link')).toHaveValue('https://coach.example.test/accept-invite?token=abc')
    // userEvent puts its own clipboard in the page; watch the write on that one
    const writeText = vi.spyOn(navigator.clipboard, 'writeText')
    await user.click(screen.getByRole('button', { name: 'Copy link' }))
    expect(writeText).toHaveBeenCalledWith('https://coach.example.test/accept-invite?token=abc')
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument()
  })

  it('says the email failed, and still gives the link', async () => {
    await openCoaches()
    server.use(
      http.post(`${API}/v1/coach/invitations`, () =>
        HttpResponse.json({ invitation: pendingInvite, delivery: 'failed', inviteLink: 'https://coach.example.test/accept-invite?token=xyz' }, { status: 201 }),
      ),
    )
    await fillAndSend('Priya', 'Nair', 'priya.nair@example.test')
    expect(await screen.findByText(/We could not send the email/)).toBeInTheDocument()
    expect(screen.getByLabelText('Invitation link')).toBeInTheDocument()
  })

  it.each([
    ['INVITE_LIMIT', 429, 'You have reached the limit of 20 invitations a day.'],
    ['ALREADY_MEMBER', 409, 'That person is already on your team.'],
    ['ALREADY_INVITED', 409, 'An invitation to that email is already pending.'],
  ])('shows a clear message for %s', async (code, status, message) => {
    await openCoaches()
    server.use(http.post(`${API}/v1/coach/invitations`, () => HttpResponse.json({ error: { code, message: 'x' } }, { status })))
    const { dialog } = await fillAndSend('Priya', 'Nair', 'priya.nair@example.test')
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(message)
  })

  it('shows a general message for anything else, and keeps what was typed', async () => {
    await openCoaches()
    server.use(http.post(`${API}/v1/coach/invitations`, () => new HttpResponse(null, { status: 500 })))
    const { dialog } = await fillAndSend('Priya', 'Nair', 'priya.nair@example.test')
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('We could not send the invitation')
    expect(within(dialog).getByLabelText('First name')).toHaveValue('Priya')
  })

  it('closes with Escape and starts empty next time', async () => {
    await openCoaches()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Add coach' }))
    const dialog = await screen.findByRole('dialog', { name: 'Add coach' })
    await user.type(within(dialog).getByLabelText('First name'), 'Half')
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Add coach' })).not.toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'Add coach' }))
    expect(within(await screen.findByRole('dialog', { name: 'Add coach' })).getByLabelText('First name')).toHaveValue('')
  })
})

describe('resend and cancel', () => {
  it('resends an invitation from its menu', async () => {
    await openCoaches([head], [expiredInvite])
    let resent = false
    server.use(
      http.post(`${API}/v1/coach/invitations/i2/resend`, () => {
        resent = true
        return HttpResponse.json({ invitation: { ...expiredInvite, status: 'pending' }, delivery: 'email' })
      }),
    )
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: /Open clients of\s*.*Late Person/ }))
    await user.click(await screen.findByRole('button', { name: 'Resend invite' }))
    expect(await screen.findByText('Invitation sent again to late@example.test')).toBeInTheDocument()
    expect(resent).toBe(true)
  })

  it('shows the new link when a resend could not be emailed', async () => {
    await openCoaches([head], [pendingInvite])
    server.use(
      http.post(`${API}/v1/coach/invitations/i1/resend`, () =>
        HttpResponse.json({ invitation: pendingInvite, delivery: 'link', inviteLink: 'https://coach.example.test/accept-invite?token=new' }),
      ),
    )
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: /Open clients of\s*.*Priya Nair/ }))
    await user.click(await screen.findByRole('button', { name: 'Resend invite' }))
    expect(await screen.findByRole('dialog', { name: 'Invitation renewed' })).toBeInTheDocument()
    expect(screen.getByLabelText('Invitation link')).toHaveValue('https://coach.example.test/accept-invite?token=new')
  })

  it('says when the daily limit stops a resend', async () => {
    await openCoaches([head], [pendingInvite])
    server.use(http.post(`${API}/v1/coach/invitations/i1/resend`, () => HttpResponse.json({ error: { code: 'INVITE_LIMIT', message: 'x' } }, { status: 429 })))
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: /Priya Nair/ }))
    await user.click(await screen.findByRole('button', { name: 'Resend invite' }))
    expect(await screen.findByText('You have reached the limit of 20 invitations a day.')).toBeInTheDocument()
  })

  it('asks before cancelling, and can be backed out of', async () => {
    await openCoaches([head], [pendingInvite])
    let cancelled = false
    server.use(
      http.post(`${API}/v1/coach/invitations/i1/cancel`, () => {
        cancelled = true
        return HttpResponse.json({ ok: true })
      }),
    )
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: /Priya Nair/ }))
    await user.click(await screen.findByRole('button', { name: 'Cancel invite' }))
    const dialog = await screen.findByRole('dialog', { name: 'Cancel this invitation?' })
    await user.click(within(dialog).getByRole('button', { name: 'Keep it' }))
    expect(cancelled).toBe(false)
  })

  it('cancels an invitation after confirming', async () => {
    const { setInvitations } = await openCoaches([head], [pendingInvite])
    server.use(
      http.post(`${API}/v1/coach/invitations/i1/cancel`, () => {
        setInvitations([])
        return HttpResponse.json({ ok: true })
      }),
    )
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: /Priya Nair/ }))
    await user.click(await screen.findByRole('button', { name: 'Cancel invite' }))
    const dialog = await screen.findByRole('dialog', { name: 'Cancel this invitation?' })
    await user.click(within(dialog).getByRole('button', { name: 'Cancel invite' }))
    expect(await screen.findByText('Invitation cancelled')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByText('Priya Nair')).not.toBeInTheDocument())
  })
})

describe('the Active / Deactivated filter', () => {
  const neha: CoachMember = { id: 'm3', userId: 'u3', role: 'coach', status: 'deactivated', displayName: 'Neha Kapoor', email: 'neha@example.test', clientCount: 0, deactivatedAt: '2026-11-12T08:00:00.000Z' }
  const old: CoachMember = { id: 'm4', userId: 'u4', role: 'coach', status: 'deactivated', displayName: null, email: 'old@example.test', clientCount: 0, deactivatedAt: '2026-09-01T08:00:00.000Z' }

  /** The team, answering for each status; records every request. */
  async function open(left: CoachMember[] = [neha, old], options: { failLeft?: boolean } = {}) {
    mockMe(headCoach)
    const requests: string[] = []
    server.use(
      http.get(`${API}/v1/coach/coaches`, ({ request }) => {
        const status = new URL(request.url).searchParams.get('status') ?? 'active'
        requests.push(status)
        if (status === 'deactivated' && options.failLeft) return HttpResponse.json({ error: { code: 'INTERNAL', message: 'x' } }, { status: 500 })
        return HttpResponse.json({ coaches: status === 'deactivated' ? left : [head, arjun], counts: { active: 2, deactivated: left.length } })
      }),
      http.get(`${API}/v1/coach/invitations`, () => HttpResponse.json({ invitations: [] })),
    )
    renderApp('/coaches', signedIn())
    await screen.findByRole('heading', { name: 'Your team' })
    return { requests, user: userEvent.setup() }
  }
  const filter = () => screen.getByRole('group', { name: 'Show coaches' })

  it('starts on the active team and asks only for it, with the number of each kind on the buttons', async () => {
    const { requests } = await open()
    expect(within(filter()).getByRole('button', { name: /^Active\s*2$/ })).toHaveAttribute('aria-pressed', 'true')
    expect(within(filter()).getByRole('button', { name: /^Deactivated\s*2$/ })).toHaveAttribute('aria-pressed', 'false')
    expect(within(screen.getByRole('list', { name: 'Coaches' })).getByText('Rahul Mehra (you)')).toBeInTheDocument()
    expect(requests).toEqual(['active'])
  })

  it('shows the deactivated coaches, with when they left, and no way into their clients', async () => {
    const { user, requests } = await open()
    await user.click(within(filter()).getByRole('button', { name: /^Deactivated/ }))
    const list = await screen.findByRole('list', { name: 'Coaches' })
    expect(within(list).getByText('Neha Kapoor')).toBeInTheDocument()
    expect(within(list).getByText('old@example.test', { selector: 'b' })).toBeInTheDocument() // no name set: the email
    expect(within(list).getAllByText('Deactivated')).toHaveLength(2)
    expect(within(list).getByText(/Deactivated 12 Nov 2026/)).toBeInTheDocument()
    expect(within(list).getByText(/Deactivated 1 Sept? 2026/)).toBeInTheDocument()
    // they left with no clients: nothing to open, no menu
    expect(within(list).queryByRole('button')).not.toBeInTheDocument()
    expect(screen.queryByText('Rahul Mehra (you)')).not.toBeInTheDocument()
    expect(screen.getByText(/Their plans and notes still show them as the author/)).toBeInTheDocument()
    expect(requests).toEqual(['active', 'deactivated'])
  })

  it('goes back to the active team, and keeps the choice from asking again for what it has', async () => {
    const { user } = await open()
    await user.click(within(filter()).getByRole('button', { name: /^Deactivated/ }))
    await screen.findByText('Neha Kapoor')
    await user.click(within(filter()).getByRole('button', { name: /^Active/ }))
    expect(within(await screen.findByRole('list', { name: 'Coaches' })).getByText('Rahul Mehra (you)')).toBeInTheDocument()
    expect(screen.queryByText('Neha Kapoor')).not.toBeInTheDocument()
    expect(within(filter()).getByRole('button', { name: /^Active/ })).toHaveAttribute('aria-pressed', 'true')
  })

  it('says so when nobody has been deactivated', async () => {
    const { user } = await open([])
    await user.click(within(filter()).getByRole('button', { name: /^Deactivated/ }))
    expect(await screen.findByText('No deactivated coaches')).toBeInTheDocument()
  })

  it('offers Retry when the deactivated coaches cannot be loaded', async () => {
    const { user } = await open([neha], { failLeft: true })
    await user.click(within(filter()).getByRole('button', { name: /^Deactivated/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent('We could not load the deactivated coaches')
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })

  it('has no accessibility violations on either list', async () => {
    const { user } = await open()
    const { container } = { container: document.body }
    expect(await axe(container)).toHaveNoViolations()
    await user.click(within(filter()).getByRole('button', { name: /^Deactivated/ }))
    await screen.findByText('Neha Kapoor')
    expect(await axe(container)).toHaveNoViolations()
  })
})

