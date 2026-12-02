import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { axe } from 'vitest-axe'

import type { FeedMeal } from '@/lib/api'
import { createFakeAuth } from '@/test/fake-auth'
import { API, headCoach, mockMe, renderApp } from '@/test/render-app'
import { server } from '@/test/server'
import { dayIn, shortDate } from './alerts'
import { feedTime, mealHeadline, mealSummary } from './feed'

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

/** The rest of the Dashboard, empty, and the feed answering from `pages` by cursor. Returns the feed requests. */
function serveFeed(pages: FeedMeal[][]) {
  const asked: URL[] = []
  server.use(
    http.get(`${API}/v1/coach/clients/overview`, () =>
      HttpResponse.json({ compliance: { both: null, training: null, nutrition: null }, touchpoints: { met: 0, of: 0 }, needs: {} }),
    ),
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
    // the type filter waits for workouts
    expect(within(card()).queryByRole('combobox')).not.toBeInTheDocument()
    await user.click(headline)
    expect(within(list).queryByText(/Paneer tikka bowl/)).not.toBeInTheDocument()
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
