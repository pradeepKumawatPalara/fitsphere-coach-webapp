import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { vi } from 'vitest'
import { axe } from 'vitest-axe'

import type { ClientCompliance, ClientListItem, ClientOverview, CoachMember, InvitedClientItem } from '@/lib/api'
import { createFakeAuth } from '@/test/fake-auth'
import { API, coach, headCoach, mockMe, renderApp } from '@/test/render-app'
import { server } from '@/test/server'

const member = (userId: string, name: string, role: 'head_coach' | 'coach', clientCount: number): CoachMember => ({
  id: `m-${userId}`,
  userId,
  role,
  status: 'active',
  displayName: name,
  email: `${userId}@example.test`,
  clientCount,
})
const team = [member('u1', 'Rahul Mehra', 'head_coach', 0), member('u2', 'Neha Kapoor', 'coach', 8), member('u3', 'Arjun Rao', 'coach', 4)]

// Aisha is overdue: her oldest unmarked workout was on 16 Nov, 11 days before "today" (27 Nov)
const AISHA: ClientCompliance = {
  training: { d7: 0, d30: 42, d90: 61 },
  nutrition: { d7: 29, d30: 56, d90: 70 },
  streak: { current: 0, best: 5 },
  touchpoints: { thisWeek: 0, goal: 1, met: false },
  nextDue: { type: 'workout', title: 'Upper A', day: '2026-11-28' },
  due: { count: 1, oldestDay: '2026-11-16' },
  asOf: '2026-11-27',
}
const OVERVIEW: ClientOverview = {
  compliance: { both: 58, training: 61, nutrition: 55 },
  touchpoints: { met: 9, of: 14 },
  needs: { overdue: 2, due_soon: 3, no_plan: 2, no_touchpoint: 5 },
}

const ALL: ClientListItem[] = Array.from({ length: 12 }, (_, i) => ({
  userId: `c${i + 1}`,
  name: i === 0 ? 'Aisha Khan' : `Client ${String(i + 1).padStart(2, '0')}`,
  goal: i === 0 ? 'Fat loss' : null,
  status: 'active',
  startedAt: '2026-10-01T00:00:00.000Z',
  coach: i % 2 === 0 ? { userId: 'u2', displayName: 'Neha Kapoor', email: 'u2@example.test' } : null,
  tags: i === 0 ? [{ id: 't1', name: 'Fat loss' }] : [],
  // only Aisha is measured here; the others show what an older server (no numbers) looks like
  compliance: i === 0 ? AISHA : null,
  needs: i === 0 ? ['overdue'] : [],
}))

const DAY = 86_400_000
const INVITED: InvitedClientItem[] = [
  {
    userId: null,
    invitationId: 'i1',
    name: 'Pooja Verma',
    email: 'pooja@example.test',
    goal: null,
    status: 'pending',
    startedAt: new Date(Date.now() - 2 * DAY).toISOString(),
    expiresAt: new Date(Date.now() + 5 * DAY).toISOString(),
    resendCount: 0,
    coach: { userId: 'u2', displayName: 'Neha Kapoor', email: 'u2@example.test' },
    tags: [],
  },
  {
    userId: null,
    invitationId: 'i2',
    name: 'Kabir Shah',
    email: 'kabir@example.test',
    goal: null,
    status: 'expired',
    startedAt: new Date(Date.now() - 9 * DAY).toISOString(),
    expiresAt: new Date(Date.now() - 2 * DAY).toISOString(),
    resendCount: 1,
    coach: null,
    tags: [],
  },
]

const auth = () => createFakeAuth({ accessToken: 'token', email: 'head@example.test' })

/** Serves ALL in pages and records every request the page makes to the list. */
function serve(options: { fail?: number; link?: string; simulate?: 'ok' | 404 | 503 } = {}) {
  const urls: URL[] = []
  const posts: string[] = []
  let invitedLeft = [...INVITED]
  let failures = options.fail ?? 0
  server.use(
    http.get(`${API}/v1/coach/clients`, ({ request }) => {
      const url = new URL(request.url)
      urls.push(url)
      if (failures > 0) {
        failures -= 1
        return HttpResponse.json({ error: { code: 'INTERNAL', message: 'x' } }, { status: 500 })
      }
      if (url.searchParams.get('status') === 'invited') return HttpResponse.json({ total: invitedLeft.length, clients: invitedLeft })
      const limit = Number(url.searchParams.get('limit'))
      const offset = Number(url.searchParams.get('offset'))
      const q = (url.searchParams.get('q') ?? '').toLowerCase()
      const needs = url.searchParams.get('needs')?.split(',') ?? null
      const rows = ALL.filter((c) => (c.name ?? '').toLowerCase().includes(q) && (needs === null || c.needs.some((n) => needs.includes(n))))
      return HttpResponse.json({ total: rows.length, clients: rows.slice(offset, offset + limit) })
    }),
    http.get(`${API}/v1/coach/clients/overview`, () => HttpResponse.json(OVERVIEW)),
    http.get(`${API}/v1/coach/clients/counts`, () => HttpResponse.json({ active: 12, invited: invitedLeft.length, archived: 1 })),
    http.post(`${API}/v1/coach/client-invitations/:id/resend`, ({ params }) => {
      posts.push(`resend ${String(params.id)}`)
      const link = options.link ?? 'https://app.example.test/join?token=abc'
      return HttpResponse.json(link === 'none' ? { invitation: { id: String(params.id), status: 'pending', expiresAt: '2026-12-08T00:00:00Z' }, delivery: 'none' } : { invitation: { id: String(params.id), status: 'pending', expiresAt: '2026-12-08T00:00:00Z' }, delivery: 'link', inviteLink: link })
    }),
    http.post(`${API}/v1/coach/client-invitations/:id/simulate-accept`, ({ params }) => {
      posts.push(`simulate ${String(params.id)}`)
      if (options.simulate === 404) return HttpResponse.json({ error: { code: 'NOT_FOUND', message: 'x' } }, { status: 404 })
      if (options.simulate === 503) return HttpResponse.json({ error: { code: 'SERVICE_UNAVAILABLE', message: 'x' } }, { status: 503 })
      invitedLeft = invitedLeft.filter((i) => i.invitationId !== params.id)
      return HttpResponse.json({ client: { userId: 'new-client' } })
    }),
    http.post(`${API}/v1/coach/client-invitations/:id/cancel`, ({ params }) => {
      posts.push(`cancel ${String(params.id)}`)
      invitedLeft = invitedLeft.filter((i) => i.invitationId !== params.id)
      return HttpResponse.json({ ok: true })
    }),
    http.get(`${API}/v1/coach/tags`, () => HttpResponse.json({ tags: [{ id: 't1', name: 'Fat loss', clientCount: 1 }] })),
  )
  return Object.assign(urls, { posts })
}
function serveTeam() {
  server.use(http.get(`${API}/v1/coach/coaches`, () => HttpResponse.json({ coaches: team })), http.get(`${API}/v1/coach/invitations`, () => HttpResponse.json({ invitations: [] })))
}

describe('Clients page on the API', () => {
  it('shows the first 9, then 9 more with Load more, and says when all were seen', async () => {
    mockMe(headCoach)
    serveTeam()
    const urls = serve()
    const user = userEvent.setup()
    renderApp('/clients', auth())

    expect(await screen.findByText('Aisha Khan')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Cards' }))
    expect(screen.getAllByRole('article')).toHaveLength(9)
    expect(screen.getByText(/Showing 9 of 12/)).toBeInTheDocument()
    expect(await screen.findByText('12 active · 2 invited · 1 archived')).toBeInTheDocument()
    expect(urls[0]?.searchParams.get('limit')).toBe('9')
    expect(urls[0]?.searchParams.get('offset')).toBe('0')

    await user.click(screen.getByRole('button', { name: 'Load more' }))
    expect(await screen.findByText("You've seen all 12 clients")).toBeInTheDocument()
    expect(screen.getAllByRole('article')).toHaveLength(12)
    expect(urls.at(-1)?.searchParams.get('offset')).toBe('9')
  })

  it('shows the coach, goal, tags and compliance of a client, and says so when a client has no numbers', async () => {
    mockMe(headCoach)
    serveTeam()
    serve()
    const user = userEvent.setup()
    renderApp('/clients', auth())

    await screen.findByText('Aisha Khan')
    await user.click(screen.getByRole('button', { name: 'Cards' }))
    const card = screen.getByText('Aisha Khan').closest('article')
    expect(card).not.toBeNull()
    const inside = within(card as HTMLElement)
    expect(inside.getByText('Neha Kapoor · Fat loss')).toBeInTheDocument()
    expect(inside.getByText('Training overdue · 11 days')).toBeInTheDocument()
    await user.click(inside.getByRole('button', { name: 'Details' }))
    expect(inside.getByText('Training · 42%')).toBeInTheDocument()
    expect(inside.getByText('Nutrition · 56%')).toBeInTheDocument()
    expect(inside.getByText('7d · 90d: 0 · 61')).toBeInTheDocument()
    expect(inside.getByText('Overdue · 16 Nov')).toBeInTheDocument()
    expect(inside.getByText('Fat loss', { selector: 'span' })).toBeInTheDocument()
    expect(inside.getByText('No check-in yet')).toBeInTheDocument()

    // a client the server sent no numbers for (an older server, or an archived client) says so instead of showing 0
    const other = within(screen.getByText('Client 02').closest('article') as HTMLElement)
    await user.click(other.getByRole('button', { name: 'Details' }))
    expect(other.getByText('Training · not available yet')).toBeInTheDocument()
  })

  it('sends the search, coach and tag choices to the API', async () => {
    mockMe(headCoach)
    serveTeam()
    const urls = serve()
    const user = userEvent.setup()
    renderApp('/clients', auth())
    await screen.findByText('Aisha Khan')

    await user.click(await screen.findByRole('checkbox', { name: /Neha Kapoor/ }))
    await waitFor(() => expect(urls.at(-1)?.searchParams.get('coaches')).toBe('u2'))
    await user.click(await screen.findByRole('button', { name: 'Fat loss' }))
    await waitFor(() => expect(urls.at(-1)?.searchParams.get('tags')).toBe('t1'))
    await user.type(screen.getByRole('textbox', { name: 'Search clients and tags' }), 'zzz')
    await waitFor(() => expect(urls.at(-1)?.searchParams.get('q')).toBe('zzz'))
    expect(await screen.findByText('No clients match')).toBeInTheDocument()
  })

  it('marks the head coach in the coach list', async () => {
    mockMe(headCoach)
    serveTeam()
    serve()
    renderApp('/clients', auth())
    expect(await screen.findByRole('checkbox', { name: /Rahul Mehra \(me\)/ })).toBeInTheDocument()
  })

  it('sorts by most urgent, as the board shows, and sends the order that is chosen', async () => {
    mockMe(headCoach)
    serveTeam()
    const urls = serve()
    const user = userEvent.setup()
    renderApp('/clients', auth())
    await screen.findByText('Aisha Khan')

    const sort = screen.getByRole('combobox', { name: 'Sorted by' })
    expect(sort).toHaveValue('urgent')
    expect(within(sort).getAllByRole('option').map((o) => o.textContent)).toEqual(['Most urgent', 'Name (A to Z)', 'Newest first'])
    expect(urls[0]?.searchParams.get('sort')).toBe('urgent')

    await user.selectOptions(sort, 'newest')
    await waitFor(() => expect(urls.at(-1)?.searchParams.get('sort')).toBe('newest'))
    expect(urls.at(-1)?.searchParams.get('offset')).toBe('0') // a new order starts again from the top
    await user.selectOptions(sort, 'name')
    await waitFor(() => expect(urls.at(-1)?.searchParams.get('sort')).toBe('name'))
  })

  it('turns the Needs filters on, with how many clients have each need, and asks the API for the one chosen', async () => {
    mockMe(headCoach)
    serveTeam()
    const urls = serve()
    const user = userEvent.setup()
    renderApp('/clients', auth())
    await screen.findByText('Aisha Khan')
    await user.click(screen.getByRole('button', { name: 'Cards' }))

    const overdue = await screen.findByRole('checkbox', { name: /^Training overdue\s*2$/ })
    expect(overdue).toBeEnabled()
    expect(screen.getByRole('checkbox', { name: /^Due in 2 days\s*3$/ })).toBeEnabled()
    expect(screen.getByRole('checkbox', { name: /^No plan\s*2$/ })).toBeEnabled()
    expect(screen.getByRole('checkbox', { name: /^No touchpoint this week\s*5$/ })).toBeEnabled()
    expect(screen.queryByText('Available once the compliance numbers are ready.')).not.toBeInTheDocument()

    await user.click(overdue)
    await waitFor(() => expect(urls.at(-1)?.searchParams.get('needs')).toBe('overdue'))
    await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(1))
    expect(screen.getByText('Aisha Khan')).toBeInTheDocument()

    await user.click(screen.getByRole('checkbox', { name: /^No plan\s*2$/ }))
    await waitFor(() => expect(urls.at(-1)?.searchParams.get('needs')).toBe('overdue,no_plan'))
  })

  it('fills the tiles from the overview, and the compliance tile follows its selector', async () => {
    mockMe(headCoach)
    serveTeam()
    serve()
    const user = userEvent.setup()
    renderApp('/clients', auth())
    const tiles = await screen.findByRole('region', { name: 'Client summary' })
    expect(await within(tiles).findByText('58%')).toBeInTheDocument()
    expect(within(tiles).getByText('64%')).toBeInTheDocument()
    expect(within(tiles).getByText('9 of 14 this week')).toBeInTheDocument()

    await user.selectOptions(within(tiles).getByRole('combobox', { name: 'Compliance type and period' }), 'training')
    expect(within(tiles).getByText('61%')).toBeInTheDocument()
    await user.selectOptions(within(tiles).getByRole('combobox', { name: 'Compliance type and period' }), 'nutrition')
    expect(within(tiles).getByText('55%')).toBeInTheDocument()
  })

  it('does not ask a coach for the team, and gives no coach filter or move item', async () => {
    mockMe(coach)
    serve() // /v1/coach/coaches is not mocked: a request to it would fail the test
    const user = userEvent.setup()
    renderApp('/clients', createFakeAuth({ accessToken: 'token', email: 'coach@example.test' }))
    await screen.findByText('Aisha Khan')
    expect(within(screen.getByRole('complementary', { name: 'Filters' })).queryByText('COACH')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'More for Aisha' }))
    expect(await screen.findByRole('menuitem', { name: 'Open calendar' })).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: /Move to another coach/ })).not.toBeInTheDocument()
  })

  it('lets the head coach open the move pop-up from the menu, and greys out only what is not in the MVP', async () => {
    mockMe(headCoach)
    serveTeam()
    serve()
    const user = userEvent.setup()
    renderApp('/clients', auth())
    await screen.findByText('Aisha Khan')
    await screen.findByRole('checkbox', { name: /Neha Kapoor/ }) // the team has loaded, so Move is offered

    await user.click(screen.getByRole('button', { name: 'More for Aisha' }))
    // Edit profile (D05.2), Edit tags and Archive (D05.1) work now; only Send message (chat is not in the MVP) is greyed out
    expect(await screen.findByRole('menuitem', { name: /Archive client/ })).not.toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByRole('menuitem', { name: /Edit profile/ })).not.toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByRole('menuitem', { name: /Edit tags/ })).not.toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByRole('menuitem', { name: /Send message/ })).toHaveAttribute('aria-disabled', 'true')
    await user.click(screen.getByRole('menuitem', { name: /Move to another coach/ }))
    expect(await screen.findByRole('dialog', { name: 'Move Aisha Khan' })).toBeInTheDocument()
  })

  it('cannot move a client who has no coach yet', async () => {
    mockMe(headCoach)
    serveTeam()
    serve()
    const user = userEvent.setup()
    renderApp('/clients', auth())
    await screen.findByText('Client 02')
    await screen.findByRole('checkbox', { name: /Neha Kapoor/ })
    // every sample client is called "Client ...", and the second one has no coach
    await user.click(screen.getAllByRole('button', { name: 'More for Client' })[0] as HTMLElement)
    expect(await screen.findByRole('menuitem', { name: /Move to another coach/ })).toHaveAttribute('aria-disabled', 'true')
  })

  it('shows an error with Retry, then the clients', async () => {
    mockMe(headCoach)
    serveTeam()
    serve({ fail: 1 })
    const user = userEvent.setup()
    renderApp('/clients', auth())
    expect(await screen.findByRole('alert')).toHaveTextContent('We could not load your clients')
    await user.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('Aisha Khan')).toBeInTheDocument()
  })

  it('asks the API for archived and for invited clients', async () => {
    mockMe(headCoach)
    serveTeam()
    const urls = serve()
    const user = userEvent.setup()
    renderApp('/clients', auth())
    await screen.findByText('Aisha Khan')

    await user.click(screen.getByRole('radio', { name: /Archived/ }))
    await waitFor(() => expect(urls.at(-1)?.searchParams.get('status')).toBe('archived'))
    await user.click(screen.getByRole('radio', { name: /Invited/ }))
    await waitFor(() => expect(urls.at(-1)?.searchParams.get('status')).toBe('invited'))
    expect(await screen.findByText('Pooja Verma')).toBeInTheDocument()
  })

  async function openInvited(service = auth()) {
    mockMe(headCoach)
    serveTeam()
    const urls = serve()
    const user = userEvent.setup()
    renderApp('/clients', service)
    await screen.findByText('Aisha Khan')
    await user.click(screen.getByRole('radio', { name: /Invited/ }))
    await screen.findByText('Pooja Verma')
    return { user, urls }
  }
  const cardOf = (name: string) => screen.getByText(name).closest('article') as HTMLElement

  it('shows invited clients with who invited, the email, the invite status and when it ends', async () => {
    const { user } = await openInvited()
    await user.click(screen.getByRole('button', { name: 'Cards' }))
    expect(screen.getAllByRole('article')).toHaveLength(2)
    const pooja = within(cardOf('Pooja Verma'))
    expect(pooja.getByText('Neha Kapoor · pooja@example.test')).toBeInTheDocument()
    expect(pooja.getByText('Invited · sent 2 days ago')).toBeInTheDocument()
    expect(pooja.getByText(/^Expires /)).toBeInTheDocument()
    const kabir = within(cardOf('Kabir Shah'))
    expect(kabir.getByText('No coach yet · kabir@example.test')).toBeInTheDocument()
    expect(kabir.getByText('Invite expired')).toBeInTheDocument()
    expect(kabir.getByText(/^Expired /)).toBeInTheDocument()
    // nothing to open yet, and no compliance on an invitation
    expect(screen.queryByRole('button', { name: /calendar/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Details' })).not.toBeInTheDocument()
  })

  it('shows invited clients in the list view without a link to a calendar', async () => {
    const { user } = await openInvited()
    await user.click(screen.getByRole('button', { name: 'List' }))
    const table = screen.getByRole('region', { name: 'Clients table' })
    expect(within(table).getByText('Invite expired')).toBeInTheDocument()
    expect(within(table).getByText(/^Expires /)).toBeInTheDocument()
    expect(within(table).queryByRole('button', { name: /calendar/i })).not.toBeInTheDocument()
  })

  it('offers Resend and Cancel for an invited client, and not the client actions', async () => {
    const { user } = await openInvited()
    await user.click(screen.getByRole('button', { name: 'More for Pooja' }))
    expect(await screen.findByRole('menuitem', { name: /Resend invite/ })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: 'Cancel invite' })).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: /Open calendar/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: /Archive client/ })).not.toBeInTheDocument()
  })

  it('resends and shows the new link to copy', async () => {
    const { user, urls } = await openInvited()
    await user.click(screen.getByRole('button', { name: 'More for Pooja' }))
    await user.click(await screen.findByRole('menuitem', { name: /Resend invite/ }))
    const dialog = await screen.findByRole('dialog', { name: 'Invitation renewed' })
    expect(within(dialog).getByRole('textbox', { name: 'Invitation link' })).toHaveValue('https://app.example.test/join?token=abc')
    expect(urls.posts).toEqual(['resend i1'])
  })

  it('resends when there is no link yet and says so without a dialog', async () => {
    mockMe(headCoach)
    serveTeam()
    const urls = serve({ link: 'none' })
    const user = userEvent.setup()
    renderApp('/clients', auth())
    await screen.findByText('Aisha Khan')
    await user.click(screen.getByRole('radio', { name: /Invited/ }))
    await screen.findByText('Pooja Verma')
    await user.click(screen.getByRole('button', { name: 'More for Pooja' }))
    await user.click(await screen.findByRole('menuitem', { name: /Resend invite/ }))
    expect(await screen.findByText(/Invitation renewed for Pooja Verma/)).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(urls.posts).toEqual(['resend i1'])
  })

  it('tells the person when the daily limit is reached', async () => {
    const { user } = await openInvited()
    server.use(http.post(`${API}/v1/coach/client-invitations/:id/resend`, () => HttpResponse.json({ error: { code: 'INVITE_LIMIT', message: 'x' } }, { status: 429 })))
    await user.click(screen.getByRole('button', { name: 'More for Pooja' }))
    await user.click(await screen.findByRole('menuitem', { name: /Resend invite/ }))
    expect(await screen.findByText('You have reached the limit of 20 invitations a day.')).toBeInTheDocument()
  })

  it('cancels after a confirmation, and the invitation and the count go away', async () => {
    const { user, urls } = await openInvited()
    await user.click(screen.getByRole('button', { name: 'More for Pooja' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Cancel invite' }))
    const dialog = await screen.findByRole('dialog', { name: 'Cancel this invitation?' })
    expect(urls.posts).toEqual([])

    await user.click(within(dialog).getByRole('button', { name: 'Keep it' }))
    expect(urls.posts).toEqual([])

    await user.click(screen.getByRole('button', { name: 'More for Pooja' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Cancel invite' }))
    await user.click(within(await screen.findByRole('dialog', { name: 'Cancel this invitation?' })).getByRole('button', { name: 'Cancel invite' }))
    expect(await screen.findByText('Invitation cancelled')).toBeInTheDocument()
    expect(urls.posts).toEqual(['cancel i1'])
    await waitFor(() => expect(screen.queryByText('Pooja Verma')).not.toBeInTheDocument())
    expect(await screen.findByText('12 active · 1 invited · 1 archived')).toBeInTheDocument()
  })

  it('offers Simulate accept to the head coach in development, and it turns the invitation into a client', async () => {
    const { user, urls } = await openInvited()
    await user.click(screen.getByRole('button', { name: 'More for Pooja' }))
    await user.click(await screen.findByRole('menuitem', { name: /Simulate accept/ }))
    expect(await screen.findByText('Pooja Verma accepted (simulated). They are now an active client.')).toBeInTheDocument()
    expect(urls.posts).toEqual(['simulate i1'])
    await waitFor(() => expect(screen.queryByText('Pooja Verma')).not.toBeInTheDocument())
    expect(screen.getByText('Kabir Shah')).toBeInTheDocument()
  })

  it('does not offer Simulate accept outside development', async () => {
    vi.stubEnv('VITE_APP_ENV', 'production')
    const { user } = await openInvited()
    await user.click(screen.getByRole('button', { name: 'More for Pooja' }))
    expect(await screen.findByRole('menuitem', { name: /Resend invite/ })).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: /Simulate accept/ })).not.toBeInTheDocument()
  })

  it('does not offer Simulate accept to a coach', async () => {
    mockMe(coach)
    serve()
    const user = userEvent.setup()
    renderApp('/clients', createFakeAuth({ accessToken: 'token', email: 'coach@example.test' }))
    await screen.findByText('Aisha Khan')
    await user.click(screen.getByRole('radio', { name: /Invited/ }))
    await screen.findByText('Pooja Verma')
    await user.click(screen.getByRole('button', { name: 'More for Pooja' }))
    expect(await screen.findByRole('menuitem', { name: /Resend invite/ })).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: /Simulate accept/ })).not.toBeInTheDocument()
  })

  it.each([
    [404, 'Simulated accept is turned off on this server. Set ALLOW_SIMULATED_ACCEPT=true in api/.env.'],
    [503, 'Simulated accept is not set up. Run "npm run dev:install" in the api folder.'],
  ] as const)('explains a %s answer from Simulate accept', async (status, message) => {
    mockMe(headCoach)
    serveTeam()
    serve({ simulate: status })
    const user = userEvent.setup()
    renderApp('/clients', auth())
    await screen.findByText('Aisha Khan')
    await user.click(screen.getByRole('radio', { name: /Invited/ }))
    await screen.findByText('Pooja Verma')
    await user.click(screen.getByRole('button', { name: 'More for Pooja' }))
    await user.click(await screen.findByRole('menuitem', { name: /Simulate accept/ }))
    expect(await screen.findByText(message)).toBeInTheDocument()
    expect(screen.getByText('Pooja Verma')).toBeInTheDocument()
  })

  it('has no accessibility violations', async () => {
    mockMe(headCoach)
    serveTeam()
    serve()
    const { container } = renderApp('/clients', auth())
    await screen.findByText('Aisha Khan')
    expect(await axe(container)).toHaveNoViolations()
  })
})
