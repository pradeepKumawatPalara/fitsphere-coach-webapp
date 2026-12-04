import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { axe } from 'vitest-axe'

import type { AdminGym, AdminGymCounts, AdminGymDetail, Invitation, Me } from '@/lib/api'
import { createFakeAuth } from '@/test/fake-auth'
import { API, headCoach, mockMe, renderApp } from '@/test/render-app'
import { server } from '@/test/server'

// The FitSphere admin's Gyms page (CW-ADR-052, board "06 · Admin · Gyms"). The API is mocked with MSW.

const admin: Me = { user: { id: 'a1', email: 'admin@fitsphere.test', onboardedAt: null }, team: null, admin: true }
const days = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString()
const BASE = `${API}/v1/coach/admin/gyms`

const iron: AdminGym = {
  id: 'g1',
  name: 'Iron Gym',
  createdAt: '2026-11-02T06:00:00Z',
  status: 'active',
  area: 'Andheri West',
  city: 'Mumbai',
  coaches: 3,
  clients: 41,
  openInvites: 0,
  headCoach: { userId: 'u1', name: 'Rahul Mehra', email: 'rahul@iron.test' },
  invite: null,
}
const pulse: AdminGym = {
  ...iron,
  id: 'g2',
  name: 'Pulse Fitness',
  status: 'pending',
  area: 'Koramangala',
  city: 'Bengaluru',
  coaches: 0,
  clients: 0,
  openInvites: 1,
  headCoach: null,
  invite: { id: 'i9', name: 'Neha Rao', email: 'neha@pulse.test', sentAt: days(-2), expiresAt: days(5) },
}
const empty: AdminGym = { ...pulse, id: 'g3', name: 'Core Studio', status: 'none', openInvites: 0, invite: null }
const counts: AdminGymCounts = { all: 3, active: 1, pending: 1, expired: 0, none: 1, coaches: 3, clients: 41, onboardedLast30Days: 2 }

const ironDetail: AdminGymDetail = {
  gym: {
    ...iron,
    timezone: 'Asia/Kolkata',
    phone: '+91 98200 11223',
    email: 'hello@iron.test',
    addressLine: '12 Link Road',
    state: 'Maharashtra',
    pinCode: '400053',
    gstin: null,
    headCoach: { userId: 'u1', name: 'Rahul Mehra', email: 'rahul@iron.test', phone: null, since: '2026-11-03T06:00:00Z', clients: 20 },
  },
  coaches: [
    { userId: 'u1', name: 'Rahul Mehra', email: 'rahul@iron.test', role: 'head_coach', clients: 20 },
    { userId: 'u2', name: 'Arjun Shah', email: 'arjun@iron.test', role: 'coach', clients: 21 },
    { userId: 'u3', name: 'Meera Iyer', email: 'meera@iron.test', role: 'coach', clients: 0 },
  ],
  invitations: [],
}

const signedIn = () => createFakeAuth({ accessToken: 'token', email: 'admin@fitsphere.test' })

type Call = { method: string; url: string; body: unknown }

// The page heading is the Dashboard-style greeting ("Good afternoon, Appbay"), so tests find it by its start.
const GREETING = /^Good (morning|afternoon|evening)/

function mockAdmin({
  gyms = [iron, pulse, empty],
  all = counts,
  detail = ironDetail,
  displayName = null,
}: { gyms?: AdminGym[]; all?: AdminGymCounts; detail?: AdminGymDetail; displayName?: string | null } = {}) {
  mockMe(admin, { settings: { displayName } })
  const calls: Call[] = []
  const record = async (request: Request) => {
    calls.push({ method: request.method, url: request.url, body: request.method === 'GET' ? null : await request.json() })
  }
  server.use(
    http.get(`${BASE}/name-check`, () => HttpResponse.json({ taken: false })),
    http.get(BASE, async ({ request }) => {
      await record(request)
      const status = new URL(request.url).searchParams.get('status')
      const shown = status && status !== 'all' ? gyms.filter((g) => g.status === status) : gyms
      return HttpResponse.json({ gyms: shown, total: shown.length, counts: all })
    }),
    http.get(`${BASE}/:gymId`, ({ params }) =>
      params.gymId === detail.gym.id ? HttpResponse.json(detail) : HttpResponse.json({ error: { code: 'NOT_FOUND', message: 'x' } }, { status: 404 }),
    ),
    http.post(BASE, async ({ request }) => {
      await record(request.clone())
      const invitation: Invitation = { id: 'i1', email: 'neha@pulse.test', invitedName: 'Neha Rao', role: 'head_coach', status: 'pending', sentAt: days(0), expiresAt: days(7), resendCount: 0 }
      const body = (await request.json()) as { headCoach?: unknown; gym: { name: string } }
      return HttpResponse.json(
        body.headCoach
          ? { gym: { id: 'g9', name: body.gym.name }, invitation, delivery: 'link', inviteLink: 'https://coach.test/accept-invite?token=abc' }
          : { gym: { id: 'g9', name: body.gym.name } },
        { status: 201 },
      )
    }),
    http.post(`${BASE}/:gymId/coaches/:userId/remove`, async ({ request }) => {
      await record(request)
      return HttpResponse.json({ ok: true })
    }),
    http.post(`${BASE}/:gymId/:action`, async ({ request }) => {
      await record(request)
      return HttpResponse.json({ ok: true })
    }),
    http.post(`${BASE}/:gymId/invitations/:id/resend`, async ({ request }) => {
      await record(request)
      const invitation: Invitation = { id: 'i9', email: 'neha@pulse.test', invitedName: 'Neha Rao', role: 'head_coach', status: 'pending', sentAt: days(0), expiresAt: days(7), resendCount: 1 }
      return HttpResponse.json({ invitation, delivery: 'link', inviteLink: 'https://coach.test/accept-invite?token=new' })
    }),
  )
  return calls
}

async function openGyms(path = '/gyms', options?: Parameters<typeof mockAdmin>[0]) {
  const calls = mockAdmin(options)
  const view = renderApp(path, signedIn())
  await screen.findByRole('heading', { name: GREETING, level: 1 })
  return { calls, ...view }
}

describe('who sees the Gyms page', () => {
  it('sends the FitSphere admin from the coach app to Gyms, with only Gyms in the menu', async () => {
    mockAdmin()
    renderApp('/dashboard', signedIn())
    expect(await screen.findByRole('heading', { name: GREETING, level: 1 })).toBeInTheDocument()
    const nav = screen.getAllByRole('navigation', { name: 'Main' })[0]
    if (!nav) throw new Error('no main menu')
    expect(within(nav).getByRole('link', { name: /^Gyms/ })).toBeInTheDocument()
    expect(within(nav).queryByRole('link', { name: /Clients/ })).not.toBeInTheDocument()
    expect(within(nav).queryByRole('link', { name: /Programs/ })).not.toBeInTheDocument()
  })

  it('sends the admin from the welcome page to Gyms', async () => {
    mockAdmin()
    renderApp('/welcome', signedIn())
    expect(await screen.findByRole('heading', { name: GREETING, level: 1 })).toBeInTheDocument()
  })

  it('sends a head coach who opens /gyms back to their dashboard', async () => {
    mockMe(headCoach)
    renderApp('/gyms', createFakeAuth({ accessToken: 'token', email: 'head@example.test' }))
    expect(await screen.findByRole('heading', { name: 'Needs attention' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Onboard gym' })).not.toBeInTheDocument()
  })
})

describe('the page header', () => {
  it('shows the date, the greeting with the admin first name, and the gym counts', async () => {
    mockAdmin({ displayName: 'Appbay Technology' })
    renderApp('/gyms', signedIn())
    const heading = await screen.findByRole('heading', { level: 1, name: /, Appbay$/ })
    expect(heading.textContent).toMatch(/^Good (morning|afternoon|evening), Appbay$/)
    expect(screen.getByText(/^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday) · \d{1,2} [A-Z][a-z]{2,3}$/)).toBeInTheDocument()
    expect(await screen.findByText(/gyms · \d+ active · \d+ waiting for a head coach/)).toBeInTheDocument()
  })

  it('greets without a name when the admin has not saved one', async () => {
    await openGyms()
    expect(screen.getByRole('heading', { level: 1 }).textContent).toMatch(/^Good (morning|afternoon|evening)$/)
  })
})

describe('the gym list', () => {
  it('shows the four tiles, the statuses in words and the head coach of each gym', async () => {
    await openGyms()
    expect(await screen.findByText('3 gyms · 1 active · 2 waiting for a head coach')).toBeInTheDocument()
    expect(screen.getByText('2 onboarded in the last 30 days')).toBeInTheDocument()
    expect(screen.getByText('1 pending · 0 expired · 1 not invited')).toBeInTheDocument()
    const table = await screen.findByRole('table', { name: 'Gyms' })
    const rows = within(table).getAllByRole('row')
    expect(rows).toHaveLength(4)
    const ironRow = rows[1]
    const pulseRow = rows[2]
    if (!ironRow || !pulseRow) throw new Error('rows missing')
    expect(within(ironRow).getByText('Rahul Mehra')).toBeInTheDocument()
    expect(within(ironRow).getByText('Active')).toBeInTheDocument()
    expect(within(ironRow).getByText('41')).toBeInTheDocument()
    expect(within(pulseRow).getByText('Invite pending')).toBeInTheDocument()
    expect(within(pulseRow).getByText(/Invited · sent 2 days ago · neha@pulse.test/)).toBeInTheDocument()
    expect(within(table).getByText('No head coach', { selector: 'span' })).toBeInTheDocument()
  })

  it('marks a replacement head coach invitation on an active gym', async () => {
    const replacing: AdminGym = { ...iron, openInvites: 1, invite: { id: 'i5', name: 'Kiran Das', email: 'kiran@iron.test', sentAt: days(-1), expiresAt: days(6) } }
    await openGyms('/gyms', { gyms: [replacing] })
    expect(await screen.findByText('Replacement invited: Kiran Das')).toBeInTheDocument()
  })

  it('asks the API for the chosen status and clears the filters again', async () => {
    const { calls } = await openGyms()
    const user = userEvent.setup()
    await user.selectOptions(screen.getByLabelText('STATUS'), 'pending')
    await waitFor(() => expect(calls.some((c) => c.url.includes('status=pending'))).toBe(true))
    expect(await screen.findByRole('button', { name: /Pulse Fitness, open summary/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Iron Gym, open summary/ })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(await screen.findByRole('button', { name: /Iron Gym, open summary/ })).toBeInTheDocument()
  })

  it('sends the search to the API after typing stops', async () => {
    const { calls } = await openGyms()
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Search gyms'), 'pulse')
    await waitFor(() => expect(calls.some((c) => c.url.includes('q=pulse'))).toBe(true))
  })

  it('invites the admin to onboard the first gym when there are none', async () => {
    await openGyms('/gyms', { gyms: [], all: { ...counts, all: 0, active: 0, pending: 0, none: 0, coaches: 0, clients: 0, onboardedLast30Days: 0 } })
    expect(await screen.findByText('No gyms yet')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Onboard gym' })).toHaveLength(2)
  })

  it('says when no gym matches the filters', async () => {
    await openGyms('/gyms?status=expired')
    expect(await screen.findByText('No gyms match')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Clear search and filters' })).toBeInTheDocument()
  })

  it('says when the gyms cannot be loaded, with a retry', async () => {
    mockMe(admin)
    server.use(http.get(BASE, () => HttpResponse.json({ error: { code: 'SERVICE_UNAVAILABLE', message: 'x' } }, { status: 503 })))
    renderApp('/gyms', signedIn())
    expect(await screen.findByText('We could not load gyms')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })

  it('has no accessibility violations', async () => {
    const { container } = await openGyms()
    await screen.findByRole('table', { name: 'Gyms' })
    expect(await axe(container)).toHaveNoViolations()
  })
})

describe('a gym summary', () => {
  it('folds the list into a column and shows the gym, its head coach and its coaches with client counts only', async () => {
    await openGyms()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /Iron Gym, open summary/ }))
    const summary = await screen.findByRole('region', { name: 'Iron Gym summary' })
    expect(within(summary).getByRole('heading', { name: 'Iron Gym' })).toBeInTheDocument()
    expect(within(summary).getByText('12 Link Road, Andheri West, Mumbai, Maharashtra 400053')).toBeInTheDocument()
    expect(within(summary).getByText('+91 98200 11223')).toBeInTheDocument()
    const coaches = within(summary).getByRole('list', { name: 'Coaches at Iron Gym' })
    expect(within(coaches).getAllByRole('listitem')).toHaveLength(3)
    expect(within(coaches).getByText('Arjun Shah')).toBeInTheDocument()
    expect(within(coaches).getByText('21')).toBeInTheDocument()
    // the list is folded: no filters, no table, a way back
    expect(screen.queryByRole('search', { name: 'Filter gyms' })).not.toBeInTheDocument()
    expect(screen.queryByRole('table', { name: 'Gyms' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Back to full gym list' }))
    expect(await screen.findByRole('table', { name: 'Gyms' })).toBeInTheDocument()
  })

  it('opens from the address, so a refresh keeps the same gym open', async () => {
    await openGyms('/gyms?gym=g1')
    expect(await screen.findByRole('region', { name: 'Iron Gym summary' })).toBeInTheDocument()
  })

  it('says when the gym no longer exists', async () => {
    await openGyms('/gyms?gym=missing')
    expect(await screen.findByText('We could not load this gym')).toBeInTheDocument()
    expect(screen.getByText('It may have been removed.')).toBeInTheDocument()
  })

  it('promotes a coach to head coach', async () => {
    const { calls } = await openGyms('/gyms?gym=g1')
    const summary = await screen.findByRole('region', { name: 'Iron Gym summary' })
    const user = userEvent.setup()
    await user.click(within(summary).getByRole('button', { name: 'Promote a coach' }))
    const dialog = await screen.findByRole('dialog', { name: 'New head coach for Iron Gym' })
    await user.click(within(dialog).getByRole('radio', { name: /Arjun Shah/ }))
    expect(within(dialog).getByText('Rahul Mehra (head coach now) becomes a coach and keeps their 20 clients.')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Make Arjun head coach' }))
    await waitFor(() => expect(calls).toContainEqual({ method: 'POST', url: `${BASE}/g1/head-coach`, body: { userId: 'u2' } }))
  })

  it('removes only a coach with no active clients', async () => {
    const { calls } = await openGyms('/gyms?gym=g1')
    const summary = await screen.findByRole('region', { name: 'Iron Gym summary' })
    const user = userEvent.setup()
    await user.click(within(summary).getByRole('button', { name: 'More actions for Iron Gym' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Remove a coach from gym' }))
    const dialog = await screen.findByRole('dialog', { name: 'Remove a coach from Iron Gym' })
    expect(within(dialog).getByRole('radio', { name: /Arjun Shah/ })).toBeDisabled()
    await user.click(within(dialog).getByRole('radio', { name: /Meera Iyer/ }))
    await user.click(within(dialog).getByRole('button', { name: 'Remove Meera Iyer' }))
    await waitFor(() => expect(calls).toContainEqual({ method: 'POST', url: `${BASE}/g1/coaches/u3/remove`, body: {} }))
  })

  it('invites a replacement head coach and shows the link to copy', async () => {
    const { calls } = await openGyms('/gyms?gym=g1')
    const summary = await screen.findByRole('region', { name: 'Iron Gym summary' })
    const user = userEvent.setup()
    server.use(
      http.post(`${BASE}/g1/invitations`, async ({ request }) => {
        calls.push({ method: 'POST', url: request.url, body: await request.json() })
        const invitation: Invitation = { id: 'i7', email: 'kiran@iron.test', invitedName: 'Kiran Das', role: 'head_coach', status: 'pending', sentAt: days(0), expiresAt: days(7), resendCount: 0 }
        return HttpResponse.json({ invitation, delivery: 'link', inviteLink: 'https://coach.test/accept-invite?token=k' }, { status: 201 })
      }),
    )
    await user.click(within(summary).getByRole('button', { name: 'Replace head coach' }))
    const dialog = await screen.findByRole('dialog', { name: 'Replace Rahul Mehra at Iron Gym' })
    await user.type(within(dialog).getByLabelText(/^First name/), 'Kiran')
    await user.type(within(dialog).getByLabelText(/^Last name/), 'Das')
    await user.type(within(dialog).getByLabelText(/^Email/), 'Kiran@Iron.test')
    await user.click(within(dialog).getByRole('button', { name: 'Create invite link' }))
    const link = await screen.findByRole('dialog', { name: 'Share this link with Kiran Das' })
    expect(within(link).getByLabelText('Invitation link for Kiran Das')).toHaveValue('https://coach.test/accept-invite?token=k')
    expect(within(link).getByText(/Rahul Mehra becomes a coach with their clients/)).toBeInTheDocument()
    expect(calls).toContainEqual({ method: 'POST', url: `${BASE}/g1/invitations`, body: { role: 'head_coach', firstName: 'Kiran', lastName: 'Das', email: 'kiran@iron.test' } })
  })

  it('has no accessibility violations', async () => {
    const { container } = await openGyms('/gyms?gym=g1')
    await screen.findByRole('region', { name: 'Iron Gym summary' })
    expect(await axe(container)).toHaveNoViolations()
  })
})

describe('row actions', () => {
  it('resends the head coach invite of the row it was chosen on, and shows the new link', async () => {
    const { calls } = await openGyms()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Actions for Pulse Fitness' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Resend invite (new link)' }))
    const link = await screen.findByRole('dialog', { name: 'New link for Neha Rao' })
    expect(within(link).getByLabelText('Invitation link for Neha Rao')).toHaveValue('https://coach.test/accept-invite?token=new')
    expect(calls.some((c) => c.method === 'POST' && c.url === `${BASE}/g2/invitations/i9/resend`)).toBe(true)
  })
})

describe('onboarding a gym', () => {
  async function fillGym(dialog: HTMLElement) {
    const user = userEvent.setup()
    await user.type(within(dialog).getByLabelText(/^Gym name/), 'Pulse Fitness')
    await user.type(within(dialog).getByLabelText(/^Gym phone/), '+91 98450 12345')
    await user.type(within(dialog).getByLabelText(/^Area \/ locality/), 'Koramangala')
    await user.type(within(dialog).getByLabelText(/^City/), 'Bengaluru')
    await user.type(within(dialog).getByLabelText(/^PIN code/), '560034')
    await user.selectOptions(within(dialog).getByLabelText(/^State/), 'Karnataka')
    return user
  }

  async function openForm() {
    const result = await openGyms()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Onboard gym' }))
    return { ...result, dialog: await screen.findByRole('dialog', { name: 'Onboard gym' }) }
  }

  it('says which required fields are missing', async () => {
    const { dialog, calls } = await openForm()
    await userEvent.setup().click(within(dialog).getByRole('button', { name: 'Save and invite' }))
    expect(await within(dialog).findByText('Enter the gym name.')).toBeInTheDocument()
    expect(within(dialog).getByText('PIN code has 6 digits.')).toBeInTheDocument()
    expect(within(dialog).getByText('Choose the state.')).toBeInTheDocument()
    expect(within(dialog).getByText('Enter a first name.')).toBeInTheDocument()
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0)
  })

  it('saves the gym and the head coach invitation, then shows the link to copy', async () => {
    const { dialog, calls } = await openForm()
    const user = await fillGym(dialog)
    await user.type(within(dialog).getByLabelText(/^First name/), 'Neha')
    await user.type(within(dialog).getByLabelText(/^Last name/), 'Rao')
    await user.type(within(dialog).getByLabelText(/^Email \*/), 'Neha@Pulse.test')
    await user.click(within(dialog).getByRole('button', { name: 'Save and invite' }))
    expect(await screen.findByRole('heading', { name: 'Share this link with Neha Rao' })).toBeInTheDocument()
    expect(screen.getByLabelText('Invitation link for Neha Rao')).toHaveValue('https://coach.test/accept-invite?token=abc')
    expect(screen.getByText(/Emails aren't sent yet/)).toBeInTheDocument()
    const post = calls.find((c) => c.method === 'POST' && c.url === BASE)
    expect(post?.body).toEqual({
      requestKey: expect.any(String) as unknown,
      gym: { name: 'Pulse Fitness', phone: '+91 98450 12345', area: 'Koramangala', city: 'Bengaluru', state: 'Karnataka', pinCode: '560034' },
      headCoach: { firstName: 'Neha', lastName: 'Rao', email: 'neha@pulse.test' },
    })
  })

  it('saves the gym only, without a head coach, when asked', async () => {
    const { dialog, calls } = await openForm()
    const user = await fillGym(dialog)
    await user.click(within(dialog).getByRole('button', { name: 'Save gym only' }))
    expect(await screen.findByText('Pulse Fitness saved. No head coach yet.')).toBeInTheDocument()
    const post = calls.find((c) => c.method === 'POST' && c.url === BASE)
    expect(post?.body).not.toHaveProperty('headCoach')
  })

  it('explains when the head coach already belongs to another gym', async () => {
    const { dialog } = await openForm()
    server.use(http.post(BASE, () => HttpResponse.json({ error: { code: 'MEMBER_OF_ANOTHER_GYM', message: 'x' } }, { status: 409 })))
    const user = await fillGym(dialog)
    await user.type(within(dialog).getByLabelText(/^First name/), 'Neha')
    await user.type(within(dialog).getByLabelText(/^Last name/), 'Rao')
    await user.type(within(dialog).getByLabelText(/^Email \*/), 'neha@pulse.test')
    await user.click(within(dialog).getByRole('button', { name: 'Save and invite' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('This person already belongs to a gym. One person can be in one gym only.')
  })

  it('has no accessibility violations', async () => {
    const { dialog } = await openForm()
    expect(await axe(dialog)).toHaveNoViolations()
  })
})
