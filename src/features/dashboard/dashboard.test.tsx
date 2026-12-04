import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { axe } from 'vitest-axe'

import type { AlertClient, AlertKey, ClientAlert, ClientOverview, CoachMember, DashboardAlertsPage, GymSettings, RecentWeeks, TouchpointClientsPage } from '@/lib/api'
import { serveCalendarApi } from '@/test/calendar-fixtures'
import { AISHA, serveClient } from '@/test/client-fixtures'
import { createFakeAuth } from '@/test/fake-auth'
import { API, coach, headCoach, mockMe, renderApp } from '@/test/render-app'
import { server } from '@/test/server'
import { addDays, dayIn, shortDate } from './alerts'

// The Dashboard (design Main2, "01b" A and B), D09.2 Needs attention (CW-ADR-039) and D03.3: first-visit
// steps and role-based UI.
const signedIn = () => createFakeAuth({ accessToken: 'token', email: 'person@example.test' })

const KEYS: AlertKey[] = [
  'missed_workouts_in_row',
  'training_due',
  'no_food_logged',
  'training_under_50',
  'nutrition_under_50',
  'protein_under_target',
  'no_weigh_in',
  'plan_ends_soon',
]
const a = (key: AlertKey, value: number | null = 2, day: string | null = null): ClientAlert => ({ key, value, day })
const client = (id: string, name: string, alerts: ClientAlert[], coachId = 'u2', coachName = 'Neha Kapoor'): AlertClient => ({
  ...AISHA.client,
  userId: id,
  name,
  needs: [],
  coach: { userId: coachId, displayName: coachName, email: `${coachId}@example.test` },
  alerts,
  snoozedUntil: null,
})
// The last 4 gym weeks, 9 Nov to 6 Dec 2026, today Thu 3 Dec: d done, m missed, r rest, c coming (D09.3 5.7)
const MARKS = { d: 'done', m: 'missed', r: 'rest', c: 'coming' } as const
const RECENT: RecentWeeks = {
  days: [...'drdrdrrdrmrdrrdrdrdrrdrmcccc'].map((ch, i) => ({
    day: addDays('2026-11-09', i),
    mark: MARKS[ch as keyof typeof MARKS],
    today: i === 24,
  })),
  thisWeek: { done: 1, planned: 4 },
}
const AISHA_ROW = { ...client('c0', 'Aisha Khan', [a('missed_workouts_in_row'), a('training_due', 1), a('nutrition_under_50', 40)]), recent: RECENT }
const DEV = client('c1', 'Dev Patel', [a('no_food_logged'), a('no_weigh_in', 9)])
const MEERA = client('c2', 'Meera Iyer', [a('plan_ends_soon', 3, '2026-11-30')], 'u3', 'Arjun Rao')
const OVERVIEW: ClientOverview = {
  compliance: { both: 58, training: 62, nutrition: 54 },
  touchpoints: { met: 9, of: 14 },
  needs: { overdue: 0, due_soon: 0, no_plan: 0, no_touchpoint: 1 },
}
const TEAM: CoachMember[] = [
  { id: 'm1', userId: 'u1', role: 'head_coach', status: 'active', displayName: 'Rahul Mehra', email: 'head@example.test', clientCount: 1, deactivatedAt: null },
  { id: 'm2', userId: 'u2', role: 'coach', status: 'active', displayName: 'Neha Kapoor', email: 'u2@example.test', clientCount: 2, deactivatedAt: null },
  { id: 'm3', userId: 'u3', role: 'coach', status: 'active', displayName: 'Arjun Rao', email: 'u3@example.test', clientCount: 4, deactivatedAt: null },
]

/**
 * Serves the dashboard like the API: alerts filtered by rule, coach and search, snoozes kept in memory, paged.
 * Returns what was asked for, so tests can check the requests.
 */
function mockDashboard(clients: AlertClient[] = [AISHA_ROW, DEV, MEERA], overview: ClientOverview = OVERVIEW) {
  const asked = {
    alerts: [] as URL[],
    overview: [] as URL[],
    clients: [] as URL[],
    feed: [] as URL[],
    tasks: [] as URL[],
    snoozes: [] as Array<{ id: string; until: string }>,
    unsnoozes: [] as string[],
    gymSettings: [] as Array<Partial<GymSettings>>,
  }
  const gym: GymSettings = { touchpointWeeklyGoal: 1, weekResetDay: 1 }
  const snoozed = new Map<string, string>()
  server.use(
    http.get(`${API}/v1/coach/clients/overview`, ({ request }) => {
      asked.overview.push(new URL(request.url))
      return HttpResponse.json(overview)
    }),
    http.get(`${API}/v1/coach/coaches`, () => HttpResponse.json({ coaches: TEAM })),
    http.get(`${API}/v1/coach/dashboard/alerts`, ({ request }) => {
      const url = new URL(request.url)
      asked.alerts.push(url)
      const coaches = url.searchParams.get('coaches')?.split(',') ?? []
      const wanted = url.searchParams.get('alerts')?.split(',') ?? []
      const q = url.searchParams.get('q')?.toLowerCase() ?? ''
      const limit = Number(url.searchParams.get('limit') ?? 6)
      const offset = Number(url.searchParams.get('offset') ?? 0)
      const inScope = clients.filter((c) => (coaches.length === 0 || coaches.includes(c.coach?.userId ?? '')) && (c.name ?? '').toLowerCase().includes(q))
      const showing = inScope.filter((c) => !snoozed.has(c.userId))
      const hidden = inScope.filter((c) => snoozed.has(c.userId)).map((c) => ({ ...c, snoozedUntil: snoozed.get(c.userId) ?? null }))
      const base = url.searchParams.get('snoozed') === 'true' ? hidden : showing
      // several filters: a client must have every one (D09.3 5.6); a count is the rows that filter would add
      const hasAll = (c: AlertClient, keys: string[]) => keys.every((k) => c.alerts.some((x) => x.key === k))
      const hits = base.filter((c) => hasAll(c, wanted))
      const counts = Object.fromEntries(KEYS.map((k) => [k, showing.filter((c) => hasAll(c, [...wanted, k])).length])) as Record<AlertKey, number>
      const page: DashboardAlertsPage = { total: hits.length, all: showing.length, snoozed: hidden.length, counts, clients: hits.slice(offset, offset + limit) }
      return HttpResponse.json(page)
    }),
    http.post(`${API}/v1/coach/clients/:id/snooze`, async ({ params, request }) => {
      const { until } = (await request.json()) as { until: string }
      asked.snoozes.push({ id: String(params.id), until })
      snoozed.set(String(params.id), `${until}T00:00:00+05:30`)
      return HttpResponse.json({ until, snoozedUntil: `${until}T00:00:00+05:30` })
    }),
    http.delete(`${API}/v1/coach/clients/:id/snooze`, ({ params }) => {
      asked.unsnoozes.push(String(params.id))
      snoozed.delete(String(params.id))
      return HttpResponse.json({ ok: true })
    }),
    // the "Touchpoints for this week" card (D09.3) reads the Clients list
    http.get(`${API}/v1/coach/dashboard/touchpoints`, ({ request }) => {
      asked.clients.push(new URL(request.url))
      const page: TouchpointClientsPage = {
        total: 1,
        goal: gym.touchpointWeeklyGoal,
        required: gym.touchpointWeeklyGoal,
        clients: [{ userId: DEV.userId, name: DEV.name, lastContactAt: null, touchpoints: 0 }],
      }
      return HttpResponse.json(page)
    }),
    // This week's to-do and the Live feed (D09.3): empty here; their own tests are in todo-card and live-feed-card
    http.get(`${API}/v1/coach/dashboard/tasks`, ({ request }) => {
      asked.tasks.push(new URL(request.url))
      return HttpResponse.json({ tasks: [], counts: { todo: 0, done: 0 }, total: 0 })
    }),
    http.get(`${API}/v1/coach/dashboard/feed`, ({ request }) => {
      asked.feed.push(new URL(request.url))
      return HttpResponse.json({ items: [], nextCursor: null })
    }),
    // the touchpoint goal (D09.3 S2), kept in memory so a save shows on the card
    http.get(`${API}/v1/coach/gym-settings`, () => HttpResponse.json(gym)),
    http.patch(`${API}/v1/coach/gym-settings`, async ({ request }) => {
      const patch = (await request.json()) as Partial<GymSettings>
      asked.gymSettings.push(patch)
      Object.assign(gym, patch)
      return HttpResponse.json(gym)
    }),
  )
  return asked
}

const needsCard = () => screen.getByRole('region', { name: 'Needs attention' })
const tomorrow = () => addDays(dayIn(new Date(), 'Asia/Kolkata'), 1)

/** The Showing switcher opens on the signed-in person's own clients; most tests want the whole gym. */
async function showEveryone() {
  await userEvent.setup().selectOptions(await screen.findByRole('combobox', { name: 'Showing' }), 'all')
}

describe('header', () => {
  it('greets the person by their saved first name, under the date', async () => {
    mockMe(headCoach, { settings: { displayName: 'Rahul Mehta' } })
    mockDashboard()
    renderApp('/dashboard', signedIn())
    await showEveryone()
    expect(await screen.findByRole('heading', { level: 1, name: /^Good (morning|afternoon|evening), Rahul$/ })).toBeInTheDocument()
    expect(screen.getByText(/^(Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day · \d{1,2} [A-Z][a-z]{2}$/)).toBeInTheDocument()
  })

  it('greets without a name when none is saved', async () => {
    mockMe(coach, { settings: { displayName: null } })
    mockDashboard()
    renderApp('/dashboard', signedIn())
    expect(await screen.findByRole('heading', { level: 1, name: /^Good (morning|afternoon|evening)$/ })).toBeInTheDocument()
  })

  it("lets the head coach show one coach's clients: the list, its counts and the tiles follow", async () => {
    mockMe(headCoach)
    const asked = mockDashboard()
    renderApp('/dashboard', signedIn())
    await showEveryone()
    const showing = await screen.findByRole('combobox', { name: 'Showing' })
    expect(within(showing).getByRole('option', { name: 'All coaches (3)' })).toBeInTheDocument()
    expect(within(showing).getByRole('option', { name: 'Rahul Mehra (me)' })).toBeInTheDocument()
    await within(needsCard()).findByText('Meera Iyer')
    await userEvent.setup().selectOptions(showing, 'u2')
    await waitFor(() => expect(within(needsCard()).queryByText('Meera Iyer')).not.toBeInTheDocument())
    expect(within(needsCard()).getByText('Dev Patel')).toBeInTheDocument()
    expect(within(needsCard()).getByRole('button', { name: 'All 2', pressed: true })).toBeInTheDocument()
    expect(asked.alerts.some((u) => u.searchParams.get('coaches') === 'u2')).toBe(true)
    expect(asked.clients.some((u) => u.searchParams.get('coaches') === 'u2')).toBe(true)
    const tiles = screen.getByRole('region', { name: 'Today at a glance' })
    await waitFor(() => expect(tileValue(tiles, 'Plans ending')).toBe('0'))
    expect(tileValue(tiles, 'Missed workouts')).toBe('1')
    expect(tileValue(tiles, 'Low nutrition')).toBe('1')
    expect(tileValue(tiles, 'No weigh-in')).toBe('1')
  })

  it('gives a coach no coach switcher', async () => {
    mockMe(coach)
    mockDashboard()
    renderApp('/dashboard', signedIn())
    await screen.findByRole('heading', { name: 'Needs attention' })
    expect(screen.queryByRole('combobox', { name: 'Showing' })).not.toBeInTheDocument()
  })

  it('searches the lists by client name', async () => {
    mockMe(headCoach)
    mockDashboard()
    renderApp('/dashboard', signedIn())
    await showEveryone()
    await within(await screen.findByRole('region', { name: 'Needs attention' })).findByText('Dev Patel')
    await userEvent.setup().type(screen.getByRole('searchbox', { name: 'Search clients' }), 'meera')
    await waitFor(() => expect(within(needsCard()).queryByText('Dev Patel')).not.toBeInTheDocument())
    expect(within(needsCard()).getByText('Meera Iyer')).toBeInTheDocument()
  })

  it('opens the Add client dialog from Invite client', async () => {
    mockMe(headCoach)
    mockDashboard()
    renderApp('/dashboard', signedIn())
    await showEveryone()
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Invite client' }))
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
  })
})

/** The big number of the card with this label. */
const tileValue = (tiles: HTMLElement, label: string) => within(within(tiles).getByText(label).closest('div')?.parentElement ?? tiles).getByText(/^\d+$/).textContent

describe('tiles', () => {
  it('shows four cards, each the number of clients behind one Needs-attention rule', async () => {
    mockMe(headCoach, { summary: { clients: 18 } })
    mockDashboard()
    renderApp('/dashboard', signedIn())
    await showEveryone()
    const tiles = await screen.findByRole('region', { name: 'Today at a glance' })
    await waitFor(() => expect(tileValue(tiles, 'Plans ending')).toBe('1'))
    expect(tileValue(tiles, 'Missed workouts')).toBe('1')
    expect(tileValue(tiles, 'Low nutrition')).toBe('1')
    expect(tileValue(tiles, 'No weigh-in')).toBe('1')
    expect(within(tiles).getByText('clients with a plan ending this week')).toBeInTheDocument()
  })
})

describe('the Showing switcher', () => {
  it("opens on the signed-in person's own clients, and All coaches is one choice away", async () => {
    mockMe(headCoach)
    const asked = mockDashboard()
    renderApp('/dashboard', signedIn())
    const showing = await screen.findByRole('combobox', { name: 'Showing' })
    // the signed-in head coach is u1 ("Rahul Mehra (me)"): the cards, Needs attention and the feed ask for u1 only
    await waitFor(() => expect(showing).toHaveValue('u1'))
    await waitFor(() => expect(asked.alerts.some((u) => u.searchParams.get('coaches') === 'u1')).toBe(true))
    await userEvent.setup().selectOptions(showing, 'all')
    await within(needsCard()).findByText('Meera Iyer')
  })
})

describe('the dates (CW-ADR-054)', () => {
  const days = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86_400_000

  it('opens on this week and sends its dates to the cards, Needs attention, My Task and the live feed', async () => {
    mockMe(headCoach)
    const asked = mockDashboard()
    renderApp('/dashboard', signedIn())
    const group = await screen.findByRole('group', { name: 'Dates' })
    const from = within(group).getByLabelText<HTMLInputElement>('Start date')
    const to = within(group).getByLabelText<HTMLInputElement>('End date')
    expect(days(from.value, to.value)).toBe(6)
    await waitFor(() => expect(asked.alerts.length).toBeGreaterThan(0))
    await waitFor(() => expect(asked.feed.length).toBeGreaterThan(0))
    await waitFor(() => expect(asked.tasks.length).toBeGreaterThan(0))
    for (const list of [asked.alerts, asked.feed, asked.tasks]) {
      expect(list.every((u) => u.searchParams.get('from') === from.value && u.searchParams.get('to') === to.value)).toBe(true)
    }
    expect(within(screen.getByRole('region', { name: 'Today at a glance' })).getByText('clients missed workouts in a row this week')).toBeInTheDocument()
  })

  it('changes every part at once when the dates change, and the cards say so', async () => {
    mockMe(headCoach)
    const asked = mockDashboard()
    renderApp('/dashboard', signedIn())
    const group = await screen.findByRole('group', { name: 'Dates' })
    fireEvent.change(within(group).getByLabelText('Start date'), { target: { value: '2026-11-01' } })
    fireEvent.change(within(group).getByLabelText('End date'), { target: { value: '2026-11-30' } })
    const asks = (list: URL[]) => list.some((u) => u.searchParams.get('from') === '2026-11-01' && u.searchParams.get('to') === '2026-11-30')
    await waitFor(() => expect(asks(asked.alerts)).toBe(true))
    await waitFor(() => expect(asks(asked.feed)).toBe(true))
    await waitFor(() => expect(asks(asked.tasks)).toBe(true))
    expect(within(screen.getByRole('region', { name: 'Today at a glance' })).getByText('clients missed workouts in a row in these dates')).toBeInTheDocument()
  })

  it('never lets the end come before the start: the other date follows', async () => {
    mockMe(headCoach)
    mockDashboard()
    renderApp('/dashboard', signedIn())
    const group = await screen.findByRole('group', { name: 'Dates' })
    fireEvent.change(within(group).getByLabelText('Start date'), { target: { value: '2026-11-01' } })
    fireEvent.change(within(group).getByLabelText('End date'), { target: { value: '2026-11-10' } })
    fireEvent.change(within(group).getByLabelText('Start date'), { target: { value: '2026-11-20' } })
    expect(within(group).getByLabelText('End date')).toHaveValue('2026-11-20')
    // a range longer than the API reads (366 days) pulls the other end in: 2024 is a leap year, so 1 Jan to 31 Dec
    fireEvent.change(within(group).getByLabelText('Start date'), { target: { value: '2024-01-01' } })
    expect(within(group).getByLabelText('End date')).toHaveValue('2024-12-31')
  })

  it('has the search box in Needs attention, not in the header', async () => {
    mockMe(headCoach)
    mockDashboard()
    renderApp('/dashboard', signedIn())
    const card = await screen.findByRole('region', { name: 'Needs attention' })
    expect(within(card).getByRole('searchbox', { name: 'Search clients' })).toBeInTheDocument()
    expect(screen.getAllByRole('searchbox', { name: 'Search clients' })).toHaveLength(1)
  })
})

describe('needs attention', () => {
  it('lists the flagged clients with what is wrong, in words', async () => {
    mockMe(headCoach)
    mockDashboard()
    renderApp('/dashboard', signedIn())
    await showEveryone()
    const card = await screen.findByRole('region', { name: 'Needs attention' })
    const dev = await within(card).findByRole('button', { name: /Dev Patel/ })
    expect(dev).toHaveTextContent('Coach Neha · Fat loss')
    expect(dev).toHaveTextContent('No food logged 2 days')
    expect(dev).toHaveTextContent('No weigh-in for 9 days')
    expect(within(card).getByRole('button', { name: /Aisha Khan/ })).toHaveTextContent('Missed 2 workouts in a row')
    expect(within(card).getByRole('button', { name: /Meera Iyer/ })).toHaveTextContent('Plan ends in 3 days')
    expect(within(card).getByRole('button', { name: 'All 3', pressed: true })).toBeInTheDocument()
  })

  it('opens a client in place with no buttons in the panel; the calendar is the row icon only', async () => {
    mockMe(headCoach)
    mockDashboard()
    renderApp('/dashboard', signedIn())
    await showEveryone()
    const aisha = await within(await screen.findByRole('region', { name: 'Needs attention' })).findByRole('button', { name: /Aisha Khan/ })
    expect(aisha).toHaveAttribute('aria-expanded', 'false')
    await userEvent.setup().click(aisha)
    expect(aisha).toHaveAttribute('aria-expanded', 'true')
    expect(within(needsCard()).getByText('60%')).toBeInTheDocument()
    // the design's panel (Dashboard owner, 3 Dec 2026, spec D09.3 5.7): last 4 weeks, this week, best streak; no touchpoints
    expect(within(needsCard()).getByRole('img', { name: 'Last 4 weeks: 9 days done, 2 missed, 13 rest days' })).toBeInTheDocument()
    expect(within(needsCard()).getByText('Green done · red missed · grey rest · outlined today')).toBeInTheDocument()
    expect(within(needsCard()).getByText('This week').nextElementSibling).toHaveTextContent('1 of 4')
    expect(within(needsCard()).getByText('workouts done')).toBeInTheDocument()
    expect(within(needsCard()).getByText('Best streak').nextElementSibling).toHaveTextContent('20 days')
    expect(within(needsCard()).getByText('now 4')).toBeInTheDocument()
    expect(within(needsCard()).queryByText('Touchpoints')).not.toBeInTheDocument()
    // no Open profile, Open calendar or Message in the opened row (Dashboard owner, 3 Dec 2026): the row's calendar
    // icon opens the calendar and its "⋯" menu opens the profile
    expect(within(needsCard()).queryByRole('link', { name: 'Open calendar' })).not.toBeInTheDocument()
    expect(within(needsCard()).queryByRole('link', { name: 'Open profile' })).not.toBeInTheDocument()
    expect(within(needsCard()).queryByRole('button', { name: /^Message Aisha$/ })).not.toBeInTheDocument()
    expect(within(needsCard()).getByRole('link', { name: 'Open calendar of Aisha' })).toHaveAttribute('href', '/clients/c0/calendar')
  })

  it('gives each row a message icon that does nothing yet and says coming soon (Dashboard owner, 3 Dec 2026)', async () => {
    mockMe(headCoach)
    mockDashboard()
    renderApp('/dashboard', signedIn())
    await showEveryone()
    const card = await screen.findByRole('region', { name: 'Needs attention' })
    const message = await within(card).findByRole('button', { name: 'Message Dev: coming soon' })
    expect(message).toHaveAttribute('aria-disabled', 'true')
    const user = userEvent.setup()
    await user.hover(message)
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Messaging is coming soon')
    await user.click(message)
    expect(screen.getByRole('region', { name: 'Needs attention' })).toBeInTheDocument() // still on the Dashboard: it goes nowhere
  })

  it("gives each row a calendar icon that points at that client's calendar", async () => {
    mockMe(headCoach)
    mockDashboard()
    renderApp('/dashboard', signedIn())
    await showEveryone()
    const card = await screen.findByRole('region', { name: 'Needs attention' })
    expect(await within(card).findByRole('link', { name: 'Open calendar of Dev' })).toHaveAttribute('href', '/clients/c1/calendar')
    expect(within(card).getByRole('link', { name: 'Open calendar of Meera' })).toHaveAttribute('href', '/clients/c2/calendar')
  })

  it("opens the client's calendar inside their client page from the row icon", async () => {
    mockMe(headCoach)
    mockDashboard([{ ...client(AISHA.client.userId, 'Aisha Khan', [a('training_due', 1)]) }])
    serveClient()
    serveCalendarApi({ from: '2026-11-09', to: '2026-12-06', today: '2026-11-27', timeZone: 'Asia/Kolkata', visibleFrom: null, visibleTo: null, activities: [], trainings: [] })
    renderApp('/dashboard', signedIn())
    const card = await screen.findByRole('region', { name: 'Needs attention' })
    await userEvent.setup().click(await within(card).findByRole('link', { name: 'Open calendar of Aisha' }))
    // the client page (D05.2) with its Calendar tab, showing the client's calendar (D06.1)
    expect(await screen.findByRole('heading', { name: 'Aisha Khan' })).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'Today' })).toBeInTheDocument()
  })

  it('narrows the list with More filters, and each count matches the rows it shows', async () => {
    mockMe(headCoach)
    const asked = mockDashboard()
    renderApp('/dashboard', signedIn())
    await showEveryone()
    const user = userEvent.setup()
    const card = await screen.findByRole('region', { name: 'Needs attention' })
    await within(card).findByText('Dev Patel')
    await user.click(within(card).getByRole('button', { name: 'More filters' }))
    const item = await screen.findByRole('menuitemcheckbox', { name: /Plan ends soon/ })
    expect(item).toHaveTextContent('Plan ends soon1')
    await user.click(item)
    await user.keyboard('{Escape}')
    await waitFor(() => expect(within(card).queryByText('Dev Patel')).not.toBeInTheDocument())
    expect(within(card).getAllByRole('listitem')).toHaveLength(1)
    expect(within(card).getByText('Meera Iyer')).toBeInTheDocument()
    expect(within(card).getByRole('button', { name: 'Plan ends soon 1', pressed: true })).toBeInTheDocument()
    expect(asked.alerts.some((u) => u.searchParams.get('alerts') === 'plan_ends_soon')).toBe(true)
    // the picked filter, clicked again, goes back to everyone
    await user.click(within(card).getByRole('button', { name: 'Plan ends soon 1' }))
    expect(await within(card).findByText('Dev Patel')).toBeInTheDocument()
  })

  it('with several filters shows only clients who have every one, and Clear filters brings everyone back (D09.3 5.6)', async () => {
    mockMe(headCoach)
    const asked = mockDashboard()
    renderApp('/dashboard', signedIn())
    await showEveryone()
    const user = userEvent.setup()
    const card = await screen.findByRole('region', { name: 'Needs attention' })
    await within(card).findByText('Dev Patel')
    // no filter ticked: no Clear filters button
    expect(within(card).queryByRole('button', { name: 'Clear filters' })).not.toBeInTheDocument()

    await user.click(within(card).getByRole('button', { name: 'More filters' }))
    await user.click(await screen.findByRole('menuitemcheckbox', { name: /Missed workouts in a row/ }))
    // with that one ticked, the other counts are what ticking them as well would show
    expect(await screen.findByRole('menuitemcheckbox', { name: /Training not logged/ })).toHaveTextContent('Training not logged1')
    expect(screen.getByRole('menuitemcheckbox', { name: /No food logged/ })).toHaveTextContent('No food logged0')
    await user.click(screen.getByRole('menuitemcheckbox', { name: /Training not logged/ }))
    await user.keyboard('{Escape}')

    // Aisha has both; Dev and Meera have neither pair
    await waitFor(() => expect(within(card).queryByText('Dev Patel')).not.toBeInTheDocument())
    expect(within(card).getByText('Aisha Khan')).toBeInTheDocument()
    expect(within(card).queryByText('Meera Iyer')).not.toBeInTheDocument()
    expect(asked.alerts.some((u) => u.searchParams.get('alerts') === 'missed_workouts_in_row,training_due')).toBe(true)

    await user.click(within(card).getByRole('button', { name: 'Clear filters' }))
    expect(await within(card).findByText('Dev Patel')).toBeInTheDocument()
    expect(within(card).getByText('Meera Iyer')).toBeInTheDocument()
    expect(within(card).getByRole('button', { name: /^All/, pressed: true })).toBeInTheDocument()
    expect(within(card).queryByRole('button', { name: 'Clear filters' })).not.toBeInTheDocument()
  })

  it("snoozes Dev until tomorrow, hides him, and Undo brings him back", async () => {
    mockMe(headCoach)
    const asked = mockDashboard()
    renderApp('/dashboard', signedIn())
    await showEveryone()
    const user = userEvent.setup()
    const card = await screen.findByRole('region', { name: 'Needs attention' })
    await within(card).findByText('Dev Patel')
    await user.click(within(card).getByRole('button', { name: 'Snooze Dev' }))
    expect(await screen.findByText("Hide Dev's alerts until…")).toBeInTheDocument()
    await user.click(screen.getByRole('menuitem', { name: new RegExp(`^Tomorrow${shortDate(tomorrow())}$`) }))
    await waitFor(() => expect(asked.snoozes).toEqual([{ id: 'c1', until: tomorrow() }]))
    await waitFor(() => expect(within(card).queryByText('Dev Patel')).not.toBeInTheDocument())
    expect(within(card).getByRole('button', { name: 'All 2', pressed: true })).toBeInTheDocument()
    expect(await screen.findByText(`Dev's alerts are hidden until ${shortDate(tomorrow())}`)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    expect(await within(card).findByText('Dev Patel')).toBeInTheDocument()
    expect(asked.unsnoozes).toEqual(['c1'])
  })

  it('lists snoozed clients on their own, and shows one again on request', async () => {
    mockMe(headCoach)
    mockDashboard()
    renderApp('/dashboard', signedIn())
    await showEveryone()
    const user = userEvent.setup()
    const card = await screen.findByRole('region', { name: 'Needs attention' })
    await within(card).findByText('Dev Patel')
    await user.click(within(card).getByRole('button', { name: 'Snooze Dev' }))
    await user.click(await screen.findByRole('menuitem', { name: /^In 3 days/ }))
    await user.click(await within(card).findByRole('button', { name: 'Show 1 snoozed client' }))
    expect(await within(card).findByText('Snoozed clients · 1')).toBeInTheDocument()
    await user.click(within(card).getByRole('button', { name: "Show Dev's alerts now" }))
    expect(await within(card).findByText('No snoozed clients')).toBeInTheDocument()
    await user.click(within(card).getByRole('button', { name: 'Back to Needs attention' }))
    expect(await within(card).findByText('Dev Patel')).toBeInTheDocument()
  })

  it('snoozes until a picked date, and refuses a day too far ahead', async () => {
    mockMe(headCoach)
    const asked = mockDashboard()
    renderApp('/dashboard', signedIn())
    await showEveryone()
    const user = userEvent.setup()
    const card = await screen.findByRole('region', { name: 'Needs attention' })
    await within(card).findByText('Dev Patel')
    await user.click(within(card).getByRole('button', { name: 'Snooze Dev' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Pick a date…' }))
    const dialog = await screen.findByRole('dialog', { name: 'Snooze Dev' })
    const field = within(dialog).getByLabelText('Show alerts again on')
    await user.clear(field)
    await user.type(field, addDays(tomorrow(), 40))
    await user.click(within(dialog).getByRole('button', { name: 'Snooze' }))
    expect(await within(dialog).findByText(/^Choose a day from/)).toBeInTheDocument()
    await user.clear(field)
    await user.type(field, addDays(tomorrow(), 4))
    await user.click(within(dialog).getByRole('button', { name: 'Snooze' }))
    await waitFor(() => expect(asked.snoozes).toEqual([{ id: 'c1', until: addDays(tomorrow(), 4) }]))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('has a row menu: coaching services, profile, message (soon) and, for the head coach, move', async () => {
    mockMe(headCoach)
    mockDashboard()
    renderApp('/dashboard', signedIn())
    await showEveryone()
    const user = userEvent.setup()
    const card = await screen.findByRole('region', { name: 'Needs attention' })
    await within(card).findByText('Dev Patel')
    await user.click(within(card).getByRole('button', { name: 'More for Dev' }))
    const menu = await screen.findByRole('menu')
    expect(within(menu).getAllByRole('menuitem').map((m) => m.textContent)).toEqual([
      'Manage coaching services',
      'Open client profile',
      'Send messageSoon',
      'Move to another coachHead coach',
    ])
    expect(within(menu).getByRole('menuitem', { name: /Send message/ })).toHaveAttribute('aria-disabled', 'true')
    expect(within(menu).getByRole('menuitem', { name: 'Open client profile' })).toHaveAttribute('href', '/clients/c1/profile')
    await user.click(within(menu).getByRole('menuitem', { name: /Move to another coach/ }))
    expect(await screen.findByRole('dialog')).toHaveTextContent('Dev Patel')
  })

  it('gives a coach no Move in the row menu', async () => {
    mockMe(coach)
    mockDashboard()
    renderApp('/dashboard', signedIn())
    const user = userEvent.setup()
    const card = await screen.findByRole('region', { name: 'Needs attention' })
    await within(card).findByText('Dev Patel')
    await user.click(within(card).getByRole('button', { name: 'More for Dev' }))
    const menu = await screen.findByRole('menu')
    expect(within(menu).queryByRole('menuitem', { name: /Move to another coach/ })).not.toBeInTheDocument()
  })

  it('says all is caught up when nobody needs anything', async () => {
    mockMe(headCoach, { summary: { clients: 2 } })
    mockDashboard([])
    renderApp('/dashboard', signedIn())
    await showEveryone()
    expect(await within(await screen.findByRole('region', { name: 'Needs attention' })).findByText('All caught up')).toBeInTheDocument()
  })

  it('offers Retry when the list cannot be loaded', async () => {
    mockMe(headCoach)
    mockDashboard()
    server.use(http.get(`${API}/v1/coach/dashboard/alerts`, () => HttpResponse.json({ error: { code: 'INTERNAL', message: 'x' } }, { status: 500 })))
    renderApp('/dashboard', signedIn())
    await showEveryone()
    const card = await screen.findByRole('region', { name: 'Needs attention' })
    expect(await within(card).findByRole('alert')).toHaveTextContent('We could not load these clients')
    expect(within(card).getByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })
})

describe('the rest of the page', () => {
  it('lists clients with no touchpoint yet this week', async () => {
    mockMe(headCoach)
    mockDashboard()
    renderApp('/dashboard', signedIn())
    await showEveryone()
    const card = await screen.findByRole('region', { name: /^Touchpoints for this week · 1$/ })
    expect(within(card).getByText('Dev Patel')).toBeInTheDocument()
    expect(within(card).getByText(/These clients still need a touchpoint this week\./)).toBeInTheDocument()
    // as design Main2 (Dashboard owner, 3 Dec 2026): no Open calendar; Message is a placeholder
    expect(within(card).queryByRole('link', { name: "Open Dev Patel's calendar" })).not.toBeInTheDocument()
    expect(within(card).getByRole('button', { name: 'Message Dev Patel: coming soon' })).toHaveAttribute('aria-disabled', 'true')
  })

  it('keeps the title "Touchpoints for this week" when everyone has had one, and says so (Dashboard owner, 3 Dec 2026)', async () => {
    mockMe(headCoach)
    mockDashboard()
    server.use(http.get(`${API}/v1/coach/dashboard/touchpoints`, () => HttpResponse.json({ total: 0, goal: 1, required: 1, clients: [] })))
    renderApp('/dashboard', signedIn())
    await showEveryone()
    const card = await screen.findByRole('region', { name: 'Touchpoints for this week' })
    expect(await within(card).findByText('Every client has had a touchpoint this week.')).toBeInTheDocument()
    expect(within(card).queryByText(/still need a touchpoint/)).not.toBeInTheDocument()
  })

  it('keeps the to-do and live feed in place until they have data', async () => {
    mockMe(headCoach)
    mockDashboard()
    renderApp('/dashboard', signedIn())
    await showEveryone()
    // both cards now load their data first (D09.3), so wait for their empty states
    expect(await within(await screen.findByRole('region', { name: "My Task" })).findByText('No tasks yet')).toBeInTheDocument()
    expect(await within(screen.getByRole('region', { name: 'Live feed' })).findByText('No activity yet')).toBeInTheDocument()
  })

  it('lets the head coach set the weekly touchpoint goal and week start, and shows the new goal (AC-DSH-22)', async () => {
    mockMe(headCoach)
    const asked = mockDashboard()
    renderApp('/dashboard', signedIn())
    await showEveryone()
    const user = userEvent.setup()
    const card = await screen.findByRole('region', { name: /^Touchpoints for this week/ })
    expect(await within(card).findByText('Goal: 1 a week per client')).toBeInTheDocument()

    await user.click(within(card).getByRole('button', { name: 'Touchpoint settings' }))
    const dialog = await screen.findByRole('dialog', { name: 'Touchpoint settings' })
    expect(within(dialog).getByLabelText('Week starts on')).toHaveValue('1')
    await user.clear(within(dialog).getByLabelText('Weekly touchpoints per client'))
    await user.type(within(dialog).getByLabelText('Weekly touchpoints per client'), '2')
    await user.selectOptions(within(dialog).getByLabelText('Week starts on'), 'Sunday')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(asked.gymSettings).toEqual([{ touchpointWeeklyGoal: 2, weekResetDay: 0 }])
    expect(await within(screen.getByRole('region', { name: /^Touchpoints for this week/ })).findByText('Goal: 2 a week per client')).toBeInTheDocument()
    // the touchpoints list is asked for again, so it counts against the new goal
    await waitFor(() => expect(asked.clients.length).toBeGreaterThan(1))
  })

  it('refuses a goal over 50 and sends nothing (AC-DSH-23)', async () => {
    mockMe(headCoach)
    const asked = mockDashboard()
    renderApp('/dashboard', signedIn())
    await showEveryone()
    const user = userEvent.setup()
    const card = await screen.findByRole('region', { name: /^Touchpoints for this week/ })
    await user.click(await within(card).findByRole('button', { name: 'Touchpoint settings' }))
    const dialog = await screen.findByRole('dialog', { name: 'Touchpoint settings' })
    await user.clear(within(dialog).getByLabelText('Weekly touchpoints per client'))
    await user.type(within(dialog).getByLabelText('Weekly touchpoints per client'), '51')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await within(dialog).findByText('Enter a whole number from 0 to 50.')).toBeInTheDocument()
    expect(asked.gymSettings).toEqual([])
    expect(await axe(dialog)).toHaveNoViolations()
  })

  it('follows the dates: asks for them, and says what they ask of each client (CW-ADR-054)', async () => {
    mockMe(headCoach)
    const asked = mockDashboard()
    server.use(
      http.get(`${API}/v1/coach/dashboard/touchpoints`, ({ request }) => {
        asked.clients.push(new URL(request.url))
        const url = new URL(request.url)
        const weeks = Math.ceil((Date.parse(String(url.searchParams.get('to'))) - Date.parse(String(url.searchParams.get('from')))) / 86_400_000 / 7 + 0.0001)
        return HttpResponse.json({ total: 1, goal: 1, required: weeks, clients: [{ userId: DEV.userId, name: DEV.name, lastContactAt: null, touchpoints: 0 }] })
      }),
    )
    renderApp('/dashboard', signedIn())
    await showEveryone()
    const group = await screen.findByRole('group', { name: 'Dates' })
    fireEvent.change(within(group).getByLabelText('Start date'), { target: { value: '2026-11-01' } })
    fireEvent.change(within(group).getByLabelText('End date'), { target: { value: '2026-11-30' } })
    await waitFor(() => expect(asked.clients.some((u) => u.searchParams.get('from') === '2026-11-01' && u.searchParams.get('to') === '2026-11-30')).toBe(true))
    const card = await screen.findByRole('region', { name: /^Touchpoints in these dates · 1$/ })
    expect(within(card).getByText('Goal: 1 a week per client · 5 in these dates')).toBeInTheDocument()
    expect(within(card).getByText(/These clients still need a touchpoint in these dates\./)).toBeInTheDocument()
  })

  it('shows a coach the goal but no way to change it (AC-DSH-24)', async () => {
    mockMe(coach)
    mockDashboard()
    renderApp('/dashboard', signedIn())
    const card = await screen.findByRole('region', { name: /^Touchpoints for this week/ })
    expect(await within(card).findByText('Goal: 1 a week per client')).toBeInTheDocument()
    expect(within(card).queryByRole('button', { name: 'Touchpoint settings' })).not.toBeInTheDocument()
  })

  it('says on each row when any coach last touched that client, or that nobody has (AC-DSH-21)', async () => {
    mockMe(headCoach)
    mockDashboard()
    const nineDaysAgo = new Date(Date.now() - 9 * 86_400_000).toISOString()
    server.use(
      http.get(`${API}/v1/coach/dashboard/touchpoints`, () =>
        HttpResponse.json({
          total: 2,
          goal: 1,
          required: 1,
          clients: [
            { userId: DEV.userId, name: DEV.name, lastContactAt: nineDaysAgo, touchpoints: 0 },
            { userId: MEERA.userId, name: MEERA.name, lastContactAt: null, touchpoints: 0 },
          ],
        }),
      ),
    )
    renderApp('/dashboard', signedIn())
    await showEveryone()
    const card = await screen.findByRole('region', { name: /^Touchpoints for this week · 2$/ })
    const rows = within(card).getAllByRole('listitem')
    expect(within(rows[0] as HTMLElement).getByText(/Last contact 9 days ago/)).toBeInTheDocument()
    expect(within(rows[1] as HTMLElement).getByText(/No contact yet/)).toBeInTheDocument()
    // only "Last contact …" before the Message button, no "N of M this week" (Dashboard owner, 3 Dec 2026)
    expect(within(card).queryByText(/this week$/)).not.toBeInTheDocument()
    // Message does nothing yet and says so: chat is not in the MVP (CW-D-19)
    const message = within(rows[0] as HTMLElement).getByRole('button', { name: 'Message Dev Patel: coming soon' })
    await userEvent.setup().hover(message)
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Messaging is coming soon')
  })

  it('lists clients without a touchpoint in a scrolling list that loads more at its bottom (D09.3 5.6)', async () => {
    mockMe(headCoach)
    mockDashboard()
    const many = Array.from({ length: 12 }, (_, i) => ({ userId: `t${i}`, name: `Client ${i + 1}`, lastContactAt: null, touchpoints: 0 }))
    const offsets: string[] = []
    server.use(
      http.get(`${API}/v1/coach/dashboard/touchpoints`, ({ request }) => {
        const url = new URL(request.url)
        const offset = Number(url.searchParams.get('offset') ?? 0)
        const limit = Number(url.searchParams.get('limit') ?? 10)
        offsets.push(String(offset))
        return HttpResponse.json({ total: many.length, goal: 1, required: 1, clients: many.slice(offset, offset + limit) })
      }),
    )
    renderApp('/dashboard', signedIn())
    await showEveryone()
    const user = userEvent.setup()
    const card = await screen.findByRole('region', { name: /^Touchpoints for this week · 12$/ })
    const list = await within(card).findByRole('list', { name: 'Clients without a touchpoint this week' })
    expect(within(list).getAllByRole('listitem')).toHaveLength(10)
    // jsdom cannot watch the scroll, so the fallback button stands in for reaching the bottom of the list
    await user.click(within(card).getByRole('button', { name: 'Show more' }))
    expect(await within(list).findByText('Client 12')).toBeInTheDocument()
    expect(within(list).getAllByRole('listitem')).toHaveLength(12)
    expect(offsets).toContain('10')
    expect(within(card).queryByRole('button', { name: 'Show more' })).not.toBeInTheDocument()
  })
})

describe('first-visit steps (D03.3)', () => {
  it('guides a head coach with no clients yet through setting up the team', async () => {
    mockMe(headCoach, { summary: { clients: 0 } })
    mockDashboard([])
    renderApp('/dashboard', signedIn())
    await showEveryone()
    const steps = await screen.findByRole('region', { name: "Let's set up Iron Gym" })
    const items = within(steps).getAllByRole('listitem')
    expect(items.map((li) => li.textContent)).toEqual([
      expect.stringContaining('Invite your first client'),
      expect.stringContaining('Add your coaches'),
      expect.stringContaining('Build or pick a program'),
    ])
    expect(within(steps).getByRole('link', { name: 'Invite client' })).toHaveAttribute('href', '/clients')
    expect(within(steps).getByRole('link', { name: 'Add coaches' })).toHaveAttribute('href', '/coaches')
    expect(within(steps).getByRole('link', { name: 'Open programs' })).toHaveAttribute('href', '/programs')
  })

  it('stops showing the steps once the team has a client', async () => {
    mockMe(headCoach, { summary: { clients: 3 } })
    mockDashboard()
    renderApp('/dashboard', signedIn())
    await showEveryone()
    await within(await screen.findByRole('region', { name: 'Needs attention' })).findByText('Dev Patel')
    expect(screen.queryByRole('region', { name: /let's set up/i })).not.toBeInTheDocument()
  })

  it('never shows the steps to a coach, even with no clients', async () => {
    mockMe(coach, { summary: { clients: 0, coaches: null } })
    mockDashboard([])
    renderApp('/dashboard', signedIn())
    await within(await screen.findByRole('region', { name: 'Needs attention' })).findByText('All caught up')
    expect(screen.queryByRole('region', { name: /let's set up/i })).not.toBeInTheDocument()
  })

  it('still shows the dashboard when the client count cannot be loaded', async () => {
    mockMe(headCoach)
    mockDashboard()
    server.use(http.get(`${API}/v1/coach/summary`, () => HttpResponse.json({ error: { code: 'INTERNAL', message: 'x' } }, { status: 500 })))
    renderApp('/dashboard', signedIn())
    await showEveryone()
    await within(await screen.findByRole('region', { name: 'Needs attention' })).findByText('Dev Patel')
    expect(screen.queryByRole('region', { name: /let's set up/i })).not.toBeInTheDocument()
  })
})

describe('accessibility', () => {
  it('has no violations with the setup steps, with a client opened, and with the snooze menu open', async () => {
    mockMe(headCoach, { summary: { clients: 0 } })
    mockDashboard()
    const { container } = renderApp('/dashboard', signedIn())
    await screen.findByRole('region', { name: "Let's set up Iron Gym" })
    await showEveryone()
    await within(needsCard()).findByText('Dev Patel')
    expect(await axe(container)).toHaveNoViolations()
    const user = userEvent.setup()
    await user.click(within(needsCard()).getByRole('button', { name: /Dev Patel/ }))
    expect(await axe(container)).toHaveNoViolations()
    await user.click(within(needsCard()).getByRole('button', { name: 'Snooze Dev' }))
    // the menu itself: Radix puts it in a portal on <body>, outside the page's landmarks by design
    expect(await axe(await screen.findByRole('menu'))).toHaveNoViolations()
  })
})
