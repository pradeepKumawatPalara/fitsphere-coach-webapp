import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { axe } from 'vitest-axe'

import { AuthFlowError } from '@/features/auth/auth-service'
import type { CoachClient, CoachInvitedClient, CoachMember } from '@/lib/api'
import { createFakeAuth } from '@/test/fake-auth'
import { API, coach, headCoach, mockMe, renderApp } from '@/test/render-app'
import { server } from '@/test/server'

const head: CoachMember = {
  id: 'm1',
  userId: 'u1',
  role: 'head_coach',
  status: 'active',
  displayName: 'Rahul Mehra',
  email: 'head@example.test',
  clientCount: 0,
}
const neha: CoachMember = {
  id: 'm2',
  userId: 'u2',
  role: 'coach',
  status: 'active',
  displayName: 'Neha Kapoor',
  email: 'neha@example.test',
  clientCount: 2,
}
const arjun: CoachMember = {
  id: 'm3',
  userId: 'u3',
  role: 'coach',
  status: 'active',
  displayName: 'Arjun Rao',
  email: 'arjun@example.test',
  clientCount: 1,
}
const aisha: CoachClient = {
  userId: 'c1',
  name: 'Aisha Khan',
  goal: 'Lose 5 kg',
  since: '2026-10-01T00:00:00Z',
  training30: 80,
  nutrition30: 60,
}
const rohan: CoachClient = { userId: 'c2', name: 'Rohan Das', goal: null, since: '2026-10-02T00:00:00Z', training30: null, nutrition30: null }
const meera: CoachClient = { userId: 'c3', name: 'Meera Iyer', goal: null, since: '2026-10-03T00:00:00Z', training30: null, nutrition30: null }
const byCoach: Record<string, CoachClient[]> = { u2: [aisha, rohan], u3: [meera], u1: [] }
const days = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString()
const pooja: CoachInvitedClient = { invitationId: 'i1', name: 'Pooja Verma', email: 'pooja@example.test', status: 'pending', sentAt: days(-2), expiresAt: days(5) }
const zoya: CoachInvitedClient = { invitationId: 'i2', name: null, email: 'zoya@example.test', status: 'expired', sentAt: days(-9), expiresAt: days(-2) }
/** The invited clients of each coach. A test can change this before it opens the page. */
let invitedBy: Record<string, CoachInvitedClient[]> = {}
beforeEach(() => {
  invitedBy = {}
})

const auth = () => createFakeAuth({ accessToken: 'token', email: 'head@example.test' })

async function openSplit(coachUserId = 'u2', service = auth()) {
  mockMe(headCoach)
  const seen: Array<{ url: string; body: unknown }> = []
  server.use(
    http.get(`${API}/v1/coach/coaches`, () => HttpResponse.json({ coaches: [head, neha, arjun] })),
    http.get(`${API}/v1/coach/invitations`, () => HttpResponse.json({ invitations: [] })),
    http.get(`${API}/v1/coach/coaches/overview`, () =>
      HttpResponse.json({ coaches: { u2: { clients: 2, training: 80, nutrition: 60 }, u3: { clients: 1, training: null, nutrition: null } }, compliance: { both: 70, training: 80, nutrition: 60 } }),
    ),
    http.get(`${API}/v1/coach/coaches/:userId/invited-clients`, ({ params, request }) => {
      const q = new URL(request.url).searchParams.get('q')?.toLowerCase() ?? ''
      const rows = (invitedBy[String(params.userId)] ?? []).filter((c) => `${c.name ?? ''} ${c.email}`.toLowerCase().includes(q))
      return HttpResponse.json({ total: rows.length, clients: rows })
    }),
    http.get(`${API}/v1/coach/coaches/:userId/clients`, ({ params, request }) => {
      const q = new URL(request.url).searchParams.get('q')?.toLowerCase() ?? ''
      const all = byCoach[String(params.userId)] ?? []
      const clients = all.filter((c) => (c.name ?? '').toLowerCase().includes(q))
      return HttpResponse.json({ total: clients.length, clients })
    }),
  )
  renderApp(`/coaches?coach=${coachUserId}`, service)
  await screen.findByRole('heading', { level: 2, name: neha.displayName ?? '' })
  return { seen, service }
}

const record = (url: string, seen: Array<{ url: string; body: unknown }>, response: object = { ok: true }) =>
  http.post(`${API}${url}`, async ({ request }) => {
    seen.push({ url, body: await request.json() })
    return HttpResponse.json(response)
  })

describe('the invited clients under a coach', () => {
  it('lists the clients a coach invited who have not accepted yet, below their clients', async () => {
    invitedBy = { u2: [pooja, zoya] }
    await openSplit()
    const section = await screen.findByRole('region', { name: "Neha's invited clients" })
    expect(within(section).getByRole('heading', { name: 'Invited · 2' })).toBeInTheDocument()
    const rows = within(within(section).getByRole('list', { name: 'Invited clients' })).getAllByRole('listitem')
    expect(rows).toHaveLength(2)
    expect(within(rows[0] as HTMLElement).getByText('Pooja Verma')).toBeInTheDocument()
    expect(within(rows[0] as HTMLElement).getByText('pooja@example.test')).toBeInTheDocument()
    expect(within(rows[0] as HTMLElement).getByText('Invited · sent 2 days ago')).toBeInTheDocument()
    // no name: the email is the name; an invitation that ran out says so
    expect(within(rows[1] as HTMLElement).getAllByText('zoya@example.test').length).toBeGreaterThan(0)
    expect(within(rows[1] as HTMLElement).getByText('Invite expired')).toBeInTheDocument()
    // they are not clients: the list of clients and its count are unchanged
    expect(within(await screen.findByRole('list', { name: 'Clients' })).queryByText('Pooja Verma')).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Clients · 2' })).toBeInTheDocument()
  })

  it("shows the coach's average and each client's own 30-day numbers, and a dash for a client with none (CQ-30)", async () => {
    await openSplit()
    const list = await screen.findByRole('list', { name: 'Clients' })
    // Aisha has 80 / 60; Rohan has nothing to measure yet, so a dash and no invented 0
    const rows = within(list).getAllByRole('listitem')
    expect(within(rows[0] as HTMLElement).getByText('80%')).toBeInTheDocument()
    expect(within(rows[0] as HTMLElement).getByText('60%')).toBeInTheDocument()
    expect(within(rows[1] as HTMLElement).getAllByLabelText('No data yet')).toHaveLength(2)
    // the coach's own cards show the average of their clients; touchpoints and check-ins are still undecided
    await waitFor(() => expect(screen.getAllByText('80%').length).toBeGreaterThan(1))
    expect(screen.getAllByLabelText('Not available yet').length).toBeGreaterThanOrEqual(2)
  })

  it('shows nothing for a coach with no invited clients', async () => {
    invitedBy = { u3: [pooja] } // another coach has an invited client, Neha has none
    await openSplit()
    await screen.findByRole('list', { name: 'Clients' })
    expect(screen.queryByRole('region', { name: /invited clients/ })).not.toBeInTheDocument()
  })

  it('narrows the invited clients with the search above the clients', async () => {
    invitedBy = { u2: [pooja, zoya] }
    const user = userEvent.setup()
    await openSplit()
    await screen.findByRole('region', { name: "Neha's invited clients" })
    await user.type(screen.getByRole('textbox', { name: "Search Neha's clients" }), 'pooja')
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Invited · 1' })).toBeInTheDocument())
    expect(screen.queryByText('Invite expired')).not.toBeInTheDocument()
  })

  it('offers Retry when the invited clients cannot be loaded, and still shows the clients', async () => {
    const user = userEvent.setup()
    await openSplit()
    server.use(http.get(`${API}/v1/coach/coaches/:userId/invited-clients`, () => HttpResponse.json({ error: { code: 'INTERNAL', message: 'x' } }, { status: 500 })))
    await user.type(screen.getByRole('textbox', { name: "Search Neha's clients" }), 'a')
    expect(await screen.findByText(/We could not load Neha's invited clients/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
    expect(screen.getByRole('list', { name: 'Clients' })).toBeInTheDocument()
  })
})

describe('click a coach to see their clients', () => {
  it("folds the list to the left and shows that coach's clients on the right", async () => {
    await openSplit()
    expect(screen.getByRole('button', { name: 'Back to full coach list' })).toBeInTheDocument()
    const clients = await screen.findByRole('list', { name: 'Clients' })
    expect(within(clients).getByText('Aisha Khan')).toBeInTheDocument()
    expect(within(clients).getByText('Lose 5 kg')).toBeInTheDocument()
    expect(within(clients).getByText('Rohan Das')).toBeInTheDocument()
    expect(within(clients).queryByText('Meera Iyer')).not.toBeInTheDocument()
    // the chosen coach is marked in the narrow list
    expect(screen.getByRole('button', { name: /^Neha Kapoor, 2 clients/ })).toHaveAttribute(
      'aria-current',
      'true',
    )
  })

  it('opens from the full list by clicking a row, and goes back', async () => {
    mockMe(headCoach)
    server.use(
      http.get(`${API}/v1/coach/coaches`, () => HttpResponse.json({ coaches: [head, neha] })),
      http.get(`${API}/v1/coach/invitations`, () => HttpResponse.json({ invitations: [] })),
      http.get(`${API}/v1/coach/coaches/:userId/clients`, () =>
        HttpResponse.json({ total: 2, clients: [aisha, rohan] }),
      ),
    )
    renderApp('/coaches', auth())
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /^Open clients of\s*.*Neha Kapoor/ }))
    expect(await screen.findByRole('heading', { level: 2, name: 'Neha Kapoor' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Back to full coach list' }))
    expect(
      await screen.findByText(
        'Click a coach to see their clients. The list folds into a narrow column on the left.',
      ),
    ).toBeInTheDocument()
  })

  it('assigns a client from the pick list to the open coach', async () => {
    mockMe(headCoach)
    const posted: unknown[] = []
    server.use(
      http.get(`${API}/v1/coach/coaches`, () => HttpResponse.json({ coaches: [head, neha, arjun] })),
      http.get(`${API}/v1/coach/invitations`, () => HttpResponse.json({ invitations: [] })),
      http.get(`${API}/v1/coach/coaches/u2/clients`, () => HttpResponse.json({ total: 2, clients: [aisha, rohan] })),
      http.get(`${API}/v1/coach/coaches/u2/assignable-clients`, () =>
        HttpResponse.json({
          total: 2,
          clients: [
            { userId: 'c3', name: 'Meera Iyer', goal: null, currentCoachUserId: 'u3' },
            { userId: 'c9', name: 'Zoya Ali', goal: null, currentCoachUserId: null },
          ],
        }),
      ),
      http.post(`${API}/v1/coach/coaches/u2/clients`, async ({ request }) => {
        posted.push(await request.json())
        return HttpResponse.json({ ok: true })
      }),
    )
    renderApp('/coaches?coach=u2', auth())
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Assign client' }))
    const dialog = await screen.findByRole('dialog')
    expect(await within(dialog).findByText('With Arjun Rao')).toBeInTheDocument()
    expect(within(dialog).getByText('No coach yet')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Assign client' })).toBeDisabled()

    await user.click(within(dialog).getByRole('radio', { name: /Zoya Ali/ }))
    await user.click(within(dialog).getByRole('button', { name: 'Assign client' }))
    await waitFor(() => expect(posted).toEqual([{ clientUserId: 'c9' }]))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('shows 5 clients at a time and pages through the rest', async () => {
    const many: CoachClient[] = Array.from({ length: 12 }, (_, i) => ({
      userId: `p${i + 1}`,
      name: `Client ${String(i + 1).padStart(2, '0')}`,
      goal: null,
      since: '2026-10-01T00:00:00Z',
      training30: null,
      nutrition30: null,
    }))
    mockMe(headCoach)
    server.use(
      http.get(`${API}/v1/coach/coaches`, () =>
        HttpResponse.json({ coaches: [head, { ...neha, clientCount: 12 }] }),
      ),
      http.get(`${API}/v1/coach/invitations`, () => HttpResponse.json({ invitations: [] })),
      http.get(`${API}/v1/coach/coaches/:userId/clients`, ({ request }) => {
        const params = new URL(request.url).searchParams
        const limit = Number(params.get('limit'))
        const offset = Number(params.get('offset'))
        return HttpResponse.json({ total: many.length, clients: many.slice(offset, offset + limit) })
      }),
    )
    renderApp('/coaches?coach=u2', auth())
    const user = userEvent.setup()
    const list = await screen.findByRole('list', { name: 'Clients' })
    expect(within(list).getAllByRole('listitem')).toHaveLength(5)
    expect(screen.getByText('Showing 1–5 of 12')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled()

    await user.click(screen.getByRole('button', { name: 'Next' }))
    expect(await screen.findByText('Client 06')).toBeInTheDocument()
    expect(screen.getByText('Showing 6–10 of 12')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Next' }))
    expect(await screen.findByText('Client 11')).toBeInTheDocument()
    expect(screen.getByText('Showing 11–12 of 12')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled()
  })

  it("searches the coach's clients", async () => {
    await openSplit()
    const user = userEvent.setup()
    await screen.findByText('Aisha Khan')
    await user.type(screen.getByLabelText("Search Neha's clients"), 'roh')
    await waitFor(() => expect(screen.queryByText('Aisha Khan')).not.toBeInTheDocument())
    expect(screen.getByText('Rohan Das')).toBeInTheDocument()
    await user.clear(screen.getByLabelText("Search Neha's clients"))
    await user.type(screen.getByLabelText("Search Neha's clients"), 'zzz')
    expect(await screen.findByText(/No clients match/)).toBeInTheDocument()
  })

  it('says so when a coach has no clients yet, and offers no menu for the head coach', async () => {
    mockMe(headCoach)
    server.use(
      http.get(`${API}/v1/coach/coaches`, () => HttpResponse.json({ coaches: [head] })),
      http.get(`${API}/v1/coach/invitations`, () => HttpResponse.json({ invitations: [] })),
      http.get(`${API}/v1/coach/coaches/:userId/clients`, () => HttpResponse.json({ total: 0, clients: [] })),
    )
    renderApp('/coaches?coach=u1', auth())
    expect(await screen.findByText(/Rahul has no clients yet/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /More actions for/ })).not.toBeInTheDocument()
  })

  it('has no accessibility violations', async () => {
    await openSplit()
    await screen.findByText('Aisha Khan')
    expect(await axe(document.body)).toHaveNoViolations()
  })
})

describe('move a client', () => {
  it('moves the client to the chosen coach after confirming', async () => {
    const { seen } = await openSplit()
    server.use(record('/v1/coach/clients/c1/move', seen))
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Move Aisha Khan to another coach' }))
    const dialog = await screen.findByRole('dialog', { name: 'Move Aisha Khan' })
    expect(within(dialog).getByText(/Aisha keeps their targets, plans and history/)).toBeInTheDocument()
    // the coach who has her now is not offered
    expect(within(dialog).queryByRole('option', { name: 'Neha Kapoor' })).not.toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Move client' })).toBeDisabled()
    await user.selectOptions(within(dialog).getByLabelText('New coach'), 'u3')
    await user.click(within(dialog).getByRole('button', { name: 'Move client' }))
    expect(await screen.findByText('Aisha Khan moved to Arjun Rao')).toBeInTheDocument()
    expect(seen).toEqual([{ url: '/v1/coach/clients/c1/move', body: { toCoachUserId: 'u3' } }])
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Move Aisha Khan' })).not.toBeInTheDocument(),
    )
  })

  it('keeps the dialog open and says what went wrong', async () => {
    await openSplit()
    server.use(
      http.post(`${API}/v1/coach/clients/c1/move`, () =>
        HttpResponse.json({ error: { code: 'INVALID_COACH', message: 'x' } }, { status: 400 }),
      ),
    )
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Move Aisha Khan to another coach' }))
    const dialog = await screen.findByRole('dialog', { name: 'Move Aisha Khan' })
    await user.selectOptions(within(dialog).getByLabelText('New coach'), 'u3')
    await user.click(within(dialog).getByRole('button', { name: 'Move client' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('That person cannot take clients')
  })
})

describe('deactivate a coach', () => {
  async function openDeactivate() {
    const ctx = await openSplit()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'More actions for Neha Kapoor' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Deactivate coach' }))
    const dialog = await screen.findByRole('dialog', { name: 'Deactivate Neha Kapoor?' })
    await within(dialog).findByText(/First choose where their 2 clients go/)
    return { ...ctx, user, dialog }
  }

  it('cannot deactivate until the clients have somewhere to go', async () => {
    const { dialog } = await openDeactivate()
    expect(within(dialog).getByRole('button', { name: 'Move 2 clients and deactivate' })).toBeDisabled()
  })

  it('sends all clients to one coach', async () => {
    const { seen, user, dialog } = await openDeactivate()
    server.use(record('/v1/coach/coaches/u2/deactivate', seen))
    await user.selectOptions(within(dialog).getByLabelText('New coach for all clients'), 'u3')
    await user.click(within(dialog).getByRole('button', { name: 'Move 2 clients and deactivate' }))
    expect(await screen.findByText('Neha Kapoor deactivated')).toBeInTheDocument()
    expect(seen).toEqual([{ url: '/v1/coach/coaches/u2/deactivate', body: { allTo: 'u3' } }])
  })

  it('lets you pick a coach for each client, and needs every one chosen', async () => {
    const { seen, user, dialog } = await openDeactivate()
    server.use(record('/v1/coach/coaches/u2/deactivate', seen))
    await user.click(within(dialog).getByRole('radio', { name: 'Pick a coach for each client' }))
    await user.selectOptions(within(dialog).getByLabelText('New coach for Aisha Khan'), 'u3')
    expect(within(dialog).getByRole('button', { name: 'Move 2 clients and deactivate' })).toBeDisabled()
    await user.selectOptions(within(dialog).getByLabelText('New coach for Rohan Das'), 'u1')
    await user.click(within(dialog).getByRole('button', { name: 'Move 2 clients and deactivate' }))
    await screen.findByText('Neha Kapoor deactivated')
    expect(seen[0]?.body).toEqual({
      assignments: [
        { clientUserId: 'c1', toCoachUserId: 'u3' },
        { clientUserId: 'c2', toCoachUserId: 'u1' },
      ],
    })
  })

  it('explains a refusal from the server', async () => {
    const { user, dialog } = await openDeactivate()
    server.use(
      http.post(`${API}/v1/coach/coaches/u2/deactivate`, () =>
        HttpResponse.json({ error: { code: 'REASSIGNMENT_REQUIRED', message: 'x' } }, { status: 409 }),
      ),
    )
    await user.selectOptions(within(dialog).getByLabelText('New coach for all clients'), 'u3')
    await user.click(within(dialog).getByRole('button', { name: 'Move 2 clients and deactivate' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Choose a new coach for every client first.',
    )
  })
})

describe('make head coach', () => {
  async function openHandOver(service = auth()) {
    await openSplit('u2', service)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'More actions for Neha Kapoor' }))
    await user.click(await screen.findByRole('menuitem', { name: /Make head coach/ }))
    const dialog = await screen.findByRole('dialog', { name: 'Make Neha Kapoor head coach?' })
    return { user, dialog, service }
  }

  it('checks your password, hands over, and takes you off the page that is no longer yours', async () => {
    const { user, dialog, service } = await openHandOver()
    const seen: Array<{ url: string; body: unknown }> = []
    server.use(record('/v1/coach/coaches/u2/make-head', seen))
    // after the swap the API says the signed-in person is a coach
    mockMe(coach)
    expect(within(dialog).getByRole('button', { name: 'Hand over' })).toBeDisabled()
    await user.type(within(dialog).getByLabelText('Your password'), 'my-password')
    await user.click(within(dialog).getByRole('button', { name: 'Hand over' }))
    expect(await screen.findByText('Neha Kapoor is now the head coach')).toBeInTheDocument()
    expect(service.confirmPassword).toHaveBeenCalledWith('my-password')
    expect(seen).toEqual([{ url: '/v1/coach/coaches/u2/make-head', body: {} }])
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Your team' })).not.toBeInTheDocument())
  })

  it('does nothing when the password is wrong', async () => {
    const service = auth()
    service.confirmPassword.mockRejectedValueOnce(new AuthFlowError('invalid_credentials'))
    const { user, dialog } = await openHandOver(service)
    let called = false
    server.use(
      http.post(`${API}/v1/coach/coaches/u2/make-head`, () => {
        called = true
        return HttpResponse.json({ ok: true })
      }),
    )
    await user.type(within(dialog).getByLabelText('Your password'), 'wrong')
    await user.click(within(dialog).getByRole('button', { name: 'Hand over' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('That password is not right.')
    expect(called).toBe(false)
  })
})
