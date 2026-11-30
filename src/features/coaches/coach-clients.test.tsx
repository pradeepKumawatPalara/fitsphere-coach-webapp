import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { axe } from 'vitest-axe'

import { AuthFlowError } from '@/features/auth/auth-service'
import type { CoachClient, CoachMember } from '@/lib/api'
import { createFakeAuth } from '@/test/fake-auth'
import { API, coach, headCoach, mockMe, renderApp } from '@/test/render-app'
import { server } from '@/test/server'

const head: CoachMember = { id: 'm1', userId: 'u1', role: 'head_coach', status: 'active', displayName: 'Rahul Mehra', email: 'head@example.test', clientCount: 0 }
const neha: CoachMember = { id: 'm2', userId: 'u2', role: 'coach', status: 'active', displayName: 'Neha Kapoor', email: 'neha@example.test', clientCount: 2 }
const arjun: CoachMember = { id: 'm3', userId: 'u3', role: 'coach', status: 'active', displayName: 'Arjun Rao', email: 'arjun@example.test', clientCount: 1 }
const aisha: CoachClient = { userId: 'c1', name: 'Aisha Khan', goal: 'Lose 5 kg', since: '2026-10-01T00:00:00Z' }
const rohan: CoachClient = { userId: 'c2', name: 'Rohan Das', goal: null, since: '2026-10-02T00:00:00Z' }
const meera: CoachClient = { userId: 'c3', name: 'Meera Iyer', goal: null, since: '2026-10-03T00:00:00Z' }
const byCoach: Record<string, CoachClient[]> = { u2: [aisha, rohan], u3: [meera], u1: [] }

const auth = () => createFakeAuth({ accessToken: 'token', email: 'head@example.test' })

async function openSplit(coachUserId = 'u2', service = auth()) {
  mockMe(headCoach)
  const seen: Array<{ url: string; body: unknown }> = []
  server.use(
    http.get(`${API}/v1/coach/coaches`, () => HttpResponse.json({ coaches: [head, neha, arjun] })),
    http.get(`${API}/v1/coach/invitations`, () => HttpResponse.json({ invitations: [] })),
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

describe('click a coach to see their clients', () => {
  it('folds the list to the left and shows that coach\'s clients on the right', async () => {
    await openSplit()
    expect(screen.getByRole('button', { name: 'Back to full coach list' })).toBeInTheDocument()
    const clients = await screen.findByRole('list', { name: 'Clients' })
    expect(within(clients).getByText('Aisha Khan')).toBeInTheDocument()
    expect(within(clients).getByText('Lose 5 kg')).toBeInTheDocument()
    expect(within(clients).getByText('Rohan Das')).toBeInTheDocument()
    expect(within(clients).queryByText('Meera Iyer')).not.toBeInTheDocument()
    // the chosen coach is marked in the narrow list
    expect(screen.getByRole('button', { name: /^Neha Kapoor, 2 clients/ })).toHaveAttribute('aria-current', 'true')
  })

  it('opens from the full list by clicking a row, and goes back', async () => {
    mockMe(headCoach)
    server.use(
      http.get(`${API}/v1/coach/coaches`, () => HttpResponse.json({ coaches: [head, neha] })),
      http.get(`${API}/v1/coach/invitations`, () => HttpResponse.json({ invitations: [] })),
      http.get(`${API}/v1/coach/coaches/:userId/clients`, () => HttpResponse.json({ total: 2, clients: [aisha, rohan] })),
    )
    renderApp('/coaches', auth())
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: "Open Neha Kapoor's clients" }))
    expect(await screen.findByRole('heading', { level: 2, name: 'Neha Kapoor' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Back to full coach list' }))
    expect(await screen.findByText('Click a coach to see their clients. The list folds into a narrow column on the left.')).toBeInTheDocument()
  })

  it('searches the coach\'s clients', async () => {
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
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Move Aisha Khan' })).not.toBeInTheDocument())
  })

  it('keeps the dialog open and says what went wrong', async () => {
    await openSplit()
    server.use(http.post(`${API}/v1/coach/clients/c1/move`, () => HttpResponse.json({ error: { code: 'INVALID_COACH', message: 'x' } }, { status: 400 })))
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
    server.use(http.post(`${API}/v1/coach/coaches/u2/deactivate`, () => HttpResponse.json({ error: { code: 'REASSIGNMENT_REQUIRED', message: 'x' } }, { status: 409 })))
    await user.selectOptions(within(dialog).getByLabelText('New coach for all clients'), 'u3')
    await user.click(within(dialog).getByRole('button', { name: 'Move 2 clients and deactivate' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Choose a new coach for every client first.')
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
