import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { axe } from 'vitest-axe'

import type { ConversationReaction, FeedItem, FeedMeal, FeedWorkout, ReactionKind } from '@/lib/api'
import { createFakeAuth } from '@/test/fake-auth'
import { API, headCoach, mockMe, renderApp } from '@/test/render-app'
import { server } from '@/test/server'
import { dayIn, shortDate } from './alerts'
import { duration, feedTime, mealHeadline, mealSummary, workoutHeadline } from './feed'

// The Live feed, meals (D09.3 slice S3, spec docs/specs/D09.3-dashboard-tasks-feed-touchpoints.md 5.3 and 9).
const signedIn = () => createFakeAuth({ accessToken: 'token', email: 'person@example.test' })
const ZONE = 'Asia/Kolkata'

const meal = (over: Partial<FeedMeal> & { id: string }): FeedMeal => ({
  kind: 'meal',
  at: new Date(Date.now() - 4 * 3_600_000).toISOString(),
  client: { userId: 'c-meera', name: 'Meera Iyer' },
  day: dayIn(new Date(), ZONE),
  mealType: 'lunch',
  foods: [
    { name: 'Paneer tikka bowl', grams: 300 },
    { name: 'Roti', grams: null },
  ],
  kcal: 640,
  proteinG: 38,
  dayTotals: { kcal: 1120, proteinG: 62, kcalTarget: 1600, proteinTarget: 110 },
  ...over,
})

const workout = (over: Partial<FeedWorkout> & { id: string }): FeedWorkout => ({
  kind: 'workout',
  at: new Date(Date.now() - 2 * 3_600_000).toISOString(),
  client: { userId: 'c-rohan', name: 'Rohan Sharma' },
  day: dayIn(new Date(), ZONE),
  activityId: 'a1',
  title: 'Push day',
  durationSeconds: 2880,
  ...over,
})

/** The rest of the Dashboard, empty, and the feed answering from `pages` by cursor. Returns the feed requests. */
function serveFeed(pages: FeedItem[][]) {
  const asked = Object.assign([] as URL[], { reactions: [] as Array<{ path: string; reaction: ReactionKind }>, overviews: 0 })
  const given = new Set<ReactionKind>()
  const reactionsNow = (): ConversationReaction[] =>
    (['thumbs_up', 'thumbs_down', 'strong', 'fire', 'love', 'celebrate'] as const).map((reaction) => ({
      reaction,
      count: given.has(reaction) ? 1 : 0,
      mine: given.has(reaction),
      fromClient: false,
      names: given.has(reaction) ? ['Rahul Mehra'] : [],
    }))
  server.use(
    http.get(`${API}/v1/coach/clients/overview`, () => {
      asked.overviews += 1
      return HttpResponse.json({ compliance: { both: null, training: null, nutrition: null }, touchpoints: { met: 0, of: 0 }, needs: {} })
    }),
    http.get(`${API}/v1/coach/coaches`, () => HttpResponse.json({ coaches: [] })),
    http.get(`${API}/v1/coach/dashboard/alerts`, () => HttpResponse.json({ total: 0, all: 0, snoozed: 0, counts: {}, clients: [] })),
    http.get(`${API}/v1/coach/clients`, () => HttpResponse.json({ total: 0, clients: [] })),
    http.get(`${API}/v1/coach/dashboard/tasks`, () => HttpResponse.json({ tasks: [], counts: { todo: 0, done: 0 }, total: 0 })),
    http.get(`${API}/v1/coach/gym-settings`, () => HttpResponse.json({ touchpointWeeklyGoal: 1, weekResetDay: 1 })),
    http.get(`${API}/v1/coach/dashboard/feed`, ({ request }) => {
      const url = new URL(request.url)
      asked.push(url)
      const i = Number(url.searchParams.get('cursor') ?? 0)
      return HttpResponse.json({ items: pages[i] ?? [], nextCursor: i + 1 < pages.length ? String(i + 1) : null })
    }),
    // the Clients tab's conversation API (D07.2), as an opened feed workout uses it
    http.get(`${API}/v1/coach/clients/:clientId/calendar/:id/conversation`, () => HttpResponse.json({ comments: [], reactions: reactionsNow() })),
    http.post(`${API}/v1/coach/clients/:clientId/calendar/:id/conversation/reactions`, async ({ request }) => {
      const { reaction } = (await request.json()) as { reaction: ReactionKind }
      asked.reactions.push({ path: new URL(request.url).pathname, reaction })
      given.add(reaction)
      return HttpResponse.json({ reactions: reactionsNow() })
    }),
  )
  return asked
}

const card = () => screen.getByRole('region', { name: 'Live feed' })

describe('feed words', () => {
  const now = new Date('2026-12-02T10:00:00Z')
  it('says how long ago, in the gym day', () => {
    expect(feedTime('2026-12-02T09:59:40Z', now, ZONE)).toBe('Just now')
    expect(feedTime('2026-12-02T09:55:00Z', now, ZONE)).toBe('5 minutes ago')
    expect(feedTime('2026-12-02T09:00:00Z', now, ZONE)).toBe('1 hour ago')
    expect(feedTime('2026-12-02T06:00:00Z', now, ZONE)).toBe('4 hours ago')
    expect(feedTime('2026-12-01T10:00:00Z', now, ZONE)).toBe('Yesterday')
    expect(feedTime('2026-11-28T10:00:00Z', now, ZONE)).toBe(shortDate('2026-11-28'))
  })
  it('names the meal and lists what is known', () => {
    expect(mealHeadline(meal({ id: 'a' }))).toBe('Meera Iyer logged lunch')
    expect(mealHeadline(meal({ id: 'a', mealType: null, client: { userId: 'x', name: null } }))).toBe('A client logged a meal')
    expect(mealSummary(meal({ id: 'a' }))).toBe('Paneer tikka bowl (300 g), Roti · 640 kcal · 38 g protein')
    expect(mealSummary(meal({ id: 'a', foods: [], kcal: null, proteinG: null }))).toBe('No details logged')
  })
  it('names the workout and says how long the timer ran', () => {
    expect(workoutHeadline(workout({ id: 'w' }))).toBe('Rohan Sharma finished Push day')
    expect(workoutHeadline(workout({ id: 'w', title: null, client: { userId: 'x', name: null } }))).toBe('A client finished a workout')
    expect(duration(null)).toBeNull()
    expect(duration(20)).toBe('1 min')
    expect(duration(2880)).toBe('48 min')
    expect(duration(3600)).toBe('1 h')
    expect(duration(3900)).toBe('1 h 5 min')
  })
})

describe('the Live feed', () => {
  it('shows each logged meal as a headline that opens to its food and the day against targets (AC-DSH-13, 14)', async () => {
    serveFeed([[meal({ id: 'm1' }), meal({ id: 'm2', client: { userId: 'c-rohan', name: 'Rohan Sharma' }, mealType: 'breakfast', dayTotals: null })]])
    mockMe(headCoach)
    renderApp('/dashboard', signedIn())
    const user = userEvent.setup()
    const list = await within(await screen.findByRole('region', { name: 'Live feed' })).findByRole('list', { name: 'Recent activity' })
    const headline = within(list).getByRole('button', { name: /Meera Iyer logged lunch/ })
    expect(headline).toHaveAttribute('aria-expanded', 'false')
    expect(within(list).getByRole('button', { name: /Rohan Sharma logged breakfast/ })).toBeInTheDocument()
    expect(within(list).getAllByText('4 hours ago · Meal')).toHaveLength(2)
    // collapsed: no details yet
    expect(within(list).queryByText(/Paneer tikka bowl/)).not.toBeInTheDocument()

    await user.click(headline)
    expect(headline).toHaveAttribute('aria-expanded', 'true')
    expect(within(list).getByText('Paneer tikka bowl (300 g), Roti · 640 kcal · 38 g protein')).toBeInTheDocument()
    expect(within(list).getByText(/Today so far: Calories 1,120 \/ 1,600 · Protein 62 \/ 110 g/)).toBeInTheDocument()
    // meals take no reactions (Dashboard owner, 2 Dec 2026)
    expect(within(card()).queryByRole('button', { name: /react/i })).not.toBeInTheDocument()
    // with workouts in the feed, the type filter is shown (it was hidden while meals were the only kind)
    expect(within(card()).getByRole('combobox', { name: 'Show in the feed' })).toHaveValue('all')
    await user.click(headline)
    expect(within(list).queryByText(/Paneer tikka bowl/)).not.toBeInTheDocument()
  })

  it('shows a finished workout with its logged time, timer and a way to its calendar (AC-DSH-13, 14)', async () => {
    serveFeed([[workout({ id: 'workout:a1' }), meal({ id: 'm1' })]])
    mockMe(headCoach)
    renderApp('/dashboard', signedIn())
    const user = userEvent.setup()
    const list = await within(await screen.findByRole('region', { name: 'Live feed' })).findByRole('list', { name: 'Recent activity' })
    const headline = within(list).getByRole('button', { name: /Rohan Sharma finished Push day/ })
    expect(within(list).getByText('2 hours ago · Workout')).toBeInTheDocument()
    await user.click(headline)
    expect(within(list).getByText('Workout timer: 48 min')).toBeInTheDocument()
    // sets and notes: the calendar's own results drawer, opened by its deep link (D07.1)
    expect(within(list).getByRole('link', { name: "See Rohan Sharma's sets and notes for Push day" })).toHaveAttribute('href', '/clients/c-rohan/calendar?workout=a1')
  })

  it('reacts and comments on a feed workout in a side panel with the calendar conversation, a touchpoint (AC-DSH-14, 19)', async () => {
    const sent = serveFeed([[workout({ id: 'workout:a1' })]])
    mockMe(headCoach)
    renderApp('/dashboard', signedIn())
    const user = userEvent.setup()
    const list = await within(await screen.findByRole('region', { name: 'Live feed' })).findByRole('list', { name: 'Recent activity' })
    await user.click(within(list).getByRole('button', { name: /Rohan Sharma finished Push day/ }))

    // in the row: a one-line summary and a button, not the whole conversation squeezed into the narrow column
    expect(await within(list).findByText('No reactions or comments yet')).toBeInTheDocument()
    expect(within(list).queryByRole('toolbar', { name: 'React to this workout' })).not.toBeInTheDocument()
    await user.click(within(list).getByRole('button', { name: "React and comment on Rohan Sharma's Push day" }))

    // the side panel: the Clients tab's own conversation, all six reactions
    const panel = await screen.findByRole('dialog', { name: 'Push day' })
    expect(within(panel).getByText(/Rohan Sharma ·/)).toBeInTheDocument()
    const bar = await within(panel).findByRole('toolbar', { name: 'React to this workout' })
    for (const label of ['Thumbs up', 'Thumbs down', 'Strong', 'On fire', 'Love', 'Celebrate']) expect(within(bar).getByRole('button', { name: label })).toBeInTheDocument()
    const overviewsBefore = sent.overviews
    await user.click(within(bar).getByRole('button', { name: 'Thumbs up' }))
    expect(await within(bar).findByRole('button', { name: 'Thumbs up, 1' })).toBeInTheDocument()
    expect(sent.reactions).toEqual([{ path: '/v1/coach/clients/c-rohan/calendar/a1/conversation/reactions', reaction: 'thumbs_up' }])
    // a reaction is a touchpoint: the Dashboard asks for its touchpoint numbers again, no reload needed
    await vi.waitFor(() => expect(sent.overviews).toBeGreaterThan(overviewsBefore))
    // and the conversation's composer, for a comment the client sees or a private note
    expect(within(panel).getByText(/No comments yet/)).toBeInTheDocument()
    expect(await axe(panel)).toHaveNoViolations()

    // closing the panel keeps the coach on the Dashboard, and the row's summary now counts the reaction
    await user.click(within(panel).getByRole('button', { name: 'Close' }))
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(await within(list).findByText('1 reaction')).toBeInTheDocument()
  })

  it('asks for workouts only, or meals only, from the type filter (AC-DSH-15)', async () => {
    const asked = serveFeed([[]])
    mockMe(headCoach)
    renderApp('/dashboard', signedIn())
    const user = userEvent.setup()
    await within(await screen.findByRole('region', { name: 'Live feed' })).findByText('No activity yet')
    expect(asked.at(-1)?.searchParams.get('type')).toBeNull()
    await user.selectOptions(within(card()).getByRole('combobox', { name: 'Show in the feed' }), 'Workouts')
    await vi.waitFor(() => expect(asked.at(-1)?.searchParams.get('type')).toBe('workout'))
    expect(await within(card()).findByText('Workouts your clients finish in the last 7 days will show here.')).toBeInTheDocument()
    await user.selectOptions(within(card()).getByRole('combobox', { name: 'Show in the feed' }), 'Meals')
    await vi.waitFor(() => expect(asked.at(-1)?.searchParams.get('type')).toBe('meal'))
  })

  it('follows the header search, and says when there is nothing (AC-DSH-15)', async () => {
    const asked = serveFeed([[]])
    mockMe(headCoach)
    renderApp('/dashboard', signedIn())
    const user = userEvent.setup()
    expect(await within(await screen.findByRole('region', { name: 'Live feed' })).findByText('No activity yet')).toBeInTheDocument()
    await user.type(screen.getByRole('searchbox', { name: 'Search clients' }), 'meera')
    await vi.waitFor(() => expect(asked.some((u) => u.searchParams.get('q') === 'meera')).toBe(true))
  })

  it('loads the next page from the cursor (AC-DSH-16)', async () => {
    const asked = serveFeed([[meal({ id: 'm1' })], [meal({ id: 'm2', mealType: 'dinner' })]])
    mockMe(headCoach)
    renderApp('/dashboard', signedIn())
    const user = userEvent.setup()
    await within(await screen.findByRole('region', { name: 'Live feed' })).findByText('Meera Iyer logged lunch')
    // jsdom cannot watch the scroll, so the fallback button stands in for scrolling to the bottom
    await user.click(within(card()).getByRole('button', { name: 'Show more' }))
    expect(await within(card()).findByText('Meera Iyer logged dinner')).toBeInTheDocument()
    expect(asked.at(-1)?.searchParams.get('cursor')).toBe('1')
    expect(within(card()).queryByRole('button', { name: 'Show more' })).not.toBeInTheDocument()
  })

  it('offers Retry when the feed cannot be loaded (AC-DSH-25)', async () => {
    serveFeed([[]])
    let fail = true
    server.use(
      http.get(`${API}/v1/coach/dashboard/feed`, () => (fail ? new HttpResponse(null, { status: 500 }) : HttpResponse.json({ items: [], nextCursor: null }))),
    )
    mockMe(headCoach)
    renderApp('/dashboard', signedIn())
    const user = userEvent.setup()
    expect(await within(await screen.findByRole('region', { name: 'Live feed' })).findByText('We could not load the live feed', {}, { timeout: 5000 })).toBeInTheDocument()
    fail = false
    await user.click(within(card()).getByRole('button', { name: 'Retry' }))
    expect(await within(card()).findByText('No activity yet')).toBeInTheDocument()
  })

  it('has no accessibility violations with an item open (AC-DSH-26)', async () => {
    serveFeed([[meal({ id: 'm1' })]])
    mockMe(headCoach)
    renderApp('/dashboard', signedIn())
    const user = userEvent.setup()
    await user.click(await within(await screen.findByRole('region', { name: 'Live feed' })).findByRole('button', { name: /Meera Iyer logged lunch/ }))
    expect(await axe(card())).toHaveNoViolations()
  })
})
