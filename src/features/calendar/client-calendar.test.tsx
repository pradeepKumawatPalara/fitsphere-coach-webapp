import { fireEvent, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { axe } from 'vitest-axe'

import { createFakeAuth } from '@/test/fake-auth'
import { CLIENT_ID, serveClient } from '@/test/client-fixtures'
import { headCoach, mockMe, renderApp } from '@/test/render-app'
import { server } from '@/test/server'
import type { ClientCalendar } from '@/lib/api'
import {
  activity,
  OVERVIEW_URL,
  serveCalendarApi,
  toItems,
  ITEMS_URL,
  serveHabits,
  plan,
  servePlans,
} from '@/test/calendar-fixtures'

const signedIn = () => createFakeAuth({ accessToken: 'token', email: 'head@example.test' })
const CALENDAR_URL = OVERVIEW_URL

// Fri 27 Nov 2026. Weeks shown: 9 Nov to 13 Dec (two before this week, this week, two after).
const CALENDAR: ClientCalendar = {
  from: '2026-11-09',
  to: '2026-12-06',
  today: '2026-11-27',
  timeZone: 'Asia/Kolkata',
  visibleFrom: null,
  visibleTo: null,
  trainings: [{ id: 't1', programName: 'Fat loss block', startDate: '2026-11-02' }],
  activities: [
    activity({
      id: 'a1',
      day: '2026-11-23',
      title: 'Lower A',
      status: 'done',
      trainingId: 't1',
      commentCount: 2,
    }),
    activity({ id: 'a2', day: '2026-11-24', title: 'Upper B', status: 'missed', trainingId: 't1' }),
    activity({
      id: 'a3',
      day: '2026-11-27',
      title: 'Upper A',
      trainingId: 't1',
      movedFromDay: '2026-11-26',
      exercises: [
        {
          id: 'e1',
          label: 'A1',
          block: 'main',
          name: 'Bench press',
          supersetGroup: 1,
          setCount: 4,
          reps: 8,
          weightKg: 60,
        },
        {
          id: 'e2',
          label: 'A2',
          block: 'main',
          name: 'Bent-over row',
          supersetGroup: 1,
          setCount: 3,
          reps: null,
          weightKg: null,
        },
      ],
    }),
    activity({ id: 'a4', day: '2026-11-28', type: 'rest', coachNote: 'Walk 8,000 steps' }),
    activity({ id: 'a5', day: '2026-12-01', title: 'Lower B' }),
    activity({ id: 'a6', day: '2026-12-02', type: 'meal', title: 'Lunch' }),
  ],
}

const serveCalendar = (calendar: ClientCalendar = CALENDAR) => serveCalendarApi(calendar)

function openCalendar() {
  mockMe(headCoach)
  serveClient()
  const view = renderApp(`/clients/${CLIENT_ID}/calendar`, signedIn())
  return view
}

describe('client calendar', () => {
  // The calendar lays its weeks out around the browser's today; fix it to the day of the sample data.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-27T05:00:00Z'))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('asks for a range of weeks and shows each week with its range, program and progress', async () => {
    const asked = serveCalendar()
    // the tag by week number follows the client's plan (D08.1, CW-D-47): a plan that began on 2 Nov
    servePlans([plan({ id: 'p1', startDate: '2026-11-02', endDate: '2026-12-27', lengthValue: 8, days: 56 })])
    openCalendar()
    const week = await screen.findByRole('region', { name: 'Week of 23 – 29 Nov' })
    expect(asked[0]).toMatch(/^\?from=\d{4}-\d{2}-\d{2}&to=\d{4}-\d{2}-\d{2}$/)
    expect(within(week).getByText('This week')).toBeInTheDocument()
    expect(within(week).getByText('Plan · week 4')).toBeInTheDocument()
    expect(within(week).getByText('Fat loss block · week 4')).toBeInTheDocument()
    expect(within(week).getByText('1 done · 1 missed · 1 to go')).toBeInTheDocument()
    expect(within(week).getByRole('progressbar', { name: /Workouts done/ })).toHaveAttribute(
      'aria-valuenow',
      '33',
    )
    expect(screen.getByRole('region', { name: 'Week of 9 – 15 Nov' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Week of 30 Nov – 6 Dec' })).toBeInTheDocument()
    expect(
      within(screen.getByRole('region', { name: 'Week of 16 – 22 Nov' })).getByText('Nothing planned'),
    ).toBeInTheDocument()
  })

  it('shows a workout with its status in words, exercises, superset link, move note and comments', async () => {
    serveCalendar()
    openCalendar()
    const friday = await screen.findByRole('group', { name: 'FRI 27 Nov' })
    expect(within(friday).getByText('TODAY')).toBeInTheDocument()
    const card = within(friday).getByRole('article', { name: 'Upper A, planned' })
    // Done, Missed and Due today are an icon with the word as its label, not text (board 02a | 2)
    expect(within(card).getByRole('img', { name: 'Due today' })).toBeInTheDocument()
    expect(within(card).queryByText('Due today')).not.toBeInTheDocument()
    expect(within(card).getByText('Moved from THU 26 Nov')).toBeInTheDocument()
    expect(within(card).getByText('Bench press')).toBeInTheDocument()
    expect(within(card).getByText('4 × 8 @ 60 kg')).toBeInTheDocument()
    expect(within(card).getByText('3 × varies')).toBeInTheDocument()
    expect(within(card).getByRole('img', { name: 'Superset with next' })).toBeInTheDocument()

    const monday = screen.getByRole('group', { name: 'MON 23 Nov' })
    expect(within(monday).getByRole('img', { name: 'Done' })).toBeInTheDocument()
    expect(within(monday).queryByText('Done')).not.toBeInTheDocument()
    expect(within(monday).getByText('2 comments')).toBeInTheDocument()
    expect(
      within(screen.getByRole('group', { name: 'TUE 24 Nov' })).getByRole('img', { name: 'Missed' }),
    ).toBeInTheDocument()
  })

  it('shows rest days and meals, and "Planned" for a workout still to come', async () => {
    serveCalendar()
    openCalendar()
    const saturday = await screen.findByRole('group', { name: 'SAT 28 Nov' })
    expect(within(saturday).getByText('Rest day', { selector: 'span' })).toBeInTheDocument()
    expect(within(saturday).getByText('Walk 8,000 steps')).toBeInTheDocument()
    expect(within(screen.getByRole('group', { name: 'TUE 1 Dec' })).getByText('Planned')).toBeInTheDocument()
    expect(within(screen.getByRole('group', { name: 'WED 2 Dec' })).getByText('Lunch')).toBeInTheDocument()
  })

  it('moves between weeks with the arrows and Today, loading weeks it does not have yet', async () => {
    const asked = serveCalendar()
    openCalendar()
    const user = userEvent.setup()
    const rangeLabel = (text: string) => screen.getByText(text, { selector: 'b[aria-live]' })
    await screen.findByRole('region', { name: 'Week of 23 – 29 Nov' })
    expect(rangeLabel('23 – 29 Nov')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Next week' }))
    expect(rangeLabel('30 Nov – 6 Dec')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Next week' }))
    expect(rangeLabel('7 – 13 Dec')).toBeInTheDocument()

    // 14 – 20 Dec is not loaded: the arrow asks for it, then lands on it
    const before = asked.length
    await user.click(screen.getByRole('button', { name: 'Next week' }))
    expect(await screen.findByRole('region', { name: 'Week of 14 – 20 Dec' })).toBeInTheDocument()
    expect(asked.length).toBeGreaterThan(before)
    expect(await screen.findByText('14 – 20 Dec', { selector: 'b[aria-live]' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Today' }))
    expect(rangeLabel('23 – 29 Nov')).toBeInTheDocument()
    for (let i = 0; i < 3; i++) await user.click(screen.getByRole('button', { name: 'Previous week' }))
    expect(await screen.findByRole('region', { name: 'Week of 2 – 8 Nov' })).toBeInTheDocument()
  })

  it('loads two more weeks at the end the person scrolls to, once they have settled on this week', async () => {
    const asked = serveCalendar()
    openCalendar()
    const calendar = await screen.findByRole('region', { name: /^Training calendar/ })
    await screen.findByRole('region', { name: 'Week of 23 – 29 Nov' })
    const first = asked.length
    // the screen has no layout in the test, so it is "at both edges"; the first moments after opening are ignored
    fireEvent.scroll(calendar)
    expect(asked.length).toBe(first)
    await new Promise((resolve) => setTimeout(resolve, 700))
    fireEvent.scroll(calendar)
    expect(await screen.findByRole('region', { name: 'Week of 26 Oct – 1 Nov' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Week of 2 – 8 Nov' })).toBeInTheDocument()
    expect(await screen.findByRole('region', { name: 'Week of 14 – 20 Dec' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Week of 21 – 27 Dec' })).toBeInTheDocument()
    expect(asked.length).toBeGreaterThan(first)
  })

  it('shows a message with Retry when more weeks cannot be loaded, and keeps the weeks it has', async () => {
    let failMore = false
    serveHabits() // this test serves the calendar by hand; habits are not what it is about
    servePlans() // nor are plans
    server.use(
      http.get(ITEMS_URL, () => HttpResponse.json({ items: toItems(CALENDAR.activities) })),
      http.get(CALENDAR_URL, ({ request }) => {
        const from = new URL(request.url).searchParams.get('from') ?? ''
        return failMore && from > '2026-12-10'
          ? HttpResponse.json({ error: { code: 'X', message: 'x' } }, { status: 500 })
          : HttpResponse.json(CALENDAR)
      }),
    )
    openCalendar()
    const user = userEvent.setup()
    await screen.findByRole('region', { name: 'Week of 23 – 29 Nov' })
    failMore = true
    for (let i = 0; i < 3; i++) await user.click(screen.getByRole('button', { name: 'Next week' }))
    expect(await screen.findByText('We could not load more weeks.')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Week of 7 – 13 Dec' })).toBeInTheDocument()
    failMore = false
    await user.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByRole('region', { name: 'Week of 14 – 20 Dec' })).toBeInTheDocument()
  })

  it('opens the calendar over the whole window, and Exit full screen or Escape brings it back', async () => {
    serveCalendar()
    openCalendar()
    const user = userEvent.setup()
    const calendar = await screen.findByRole('region', { name: 'Training calendar, scroll for earlier and upcoming weeks' })
    const root = calendar.closest('.fixed')
    expect(root).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Open calendar in full screen' }))
    expect(calendar.closest('.fixed')).not.toBeNull()
    await user.click(screen.getByRole('button', { name: 'Exit full screen' }))
    expect(calendar.closest('.fixed')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Open calendar in full screen' }))
    await user.keyboard('{Escape}')
    expect(calendar.closest('.fixed')).toBeNull()
    expect(screen.getByRole('button', { name: 'Open calendar in full screen' })).toBeInTheDocument()
  })

  it('has no accessibility violations', async () => {
    serveCalendar()
    const { container } = openCalendar()
    await screen.findByRole('region', { name: 'Week of 23 – 29 Nov' })
    expect(await axe(container)).toHaveNoViolations()
  })

  it('shows a loading state, then an error with Retry that loads the calendar', async () => {
    let fail = true
    server.use(
      http.get(ITEMS_URL, () => HttpResponse.json({ items: toItems(CALENDAR.activities) })),
      http.get(CALENDAR_URL, () =>
        fail
          ? HttpResponse.json({ error: { code: 'X', message: 'x' } }, { status: 500 })
          : HttpResponse.json(CALENDAR),
      ),
    )
    openCalendar()
    expect(await screen.findByText('We could not load the calendar')).toBeInTheDocument()
    fail = false
    await userEvent.setup().click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByRole('region', { name: 'Week of 23 – 29 Nov' })).toBeInTheDocument()
  })

  it('shows empty weeks, not an error, for a client with nothing planned', async () => {
    serveCalendar({ ...CALENDAR, activities: [], trainings: [] })
    openCalendar()
    const week = await screen.findByRole('region', { name: 'Week of 23 – 29 Nov' })
    expect(within(week).getByText('Nothing planned')).toBeInTheDocument()
    expect(within(week).getByText('No program assigned')).toBeInTheDocument()
  })
})
