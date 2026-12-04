import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { axe } from 'vitest-axe'

import { createFakeAuth } from '@/test/fake-auth'
import { CLIENT_ID, serveClient } from '@/test/client-fixtures'
import { headCoach, mockMe, renderApp } from '@/test/render-app'
import { server } from '@/test/server'
import type { ClientCalendar, Conversation, ExerciseHistoryPage, ExerciseHistoryTab, WorkoutResults } from '@/lib/api'
import { activity, ITEMS_URL, serveCalendarApi, toItems } from '@/test/calendar-fixtures'

// Task D07.4: the exercise history dialog of board 02c, opened by the History icon of an exercise in the workout drawer.

const UPPER = activity({
  id: 'a3',
  day: '2026-11-27',
  title: 'Upper A',
  status: 'done',
  exercises: [
    {
      id: 'e1',
      name: 'Bench press',
      label: 'A',
      block: 'main' as const,
      supersetGroup: null,
      setCount: 2,
      reps: 8,
      weightKg: 60,
    },
  ],
})
const LOGGED: WorkoutResults = {
  logged: {
    recordedAt: '2026-11-27T12:00:00.000Z',
    durationSeconds: 2880,
    exercises: [{ name: 'Bench press', note: null, sets: [{ reps: 8, weightGrams: 60000, seconds: null }] }],
  },
}
const EMPTY: Conversation = { comments: [], reactions: [], exerciseReactions: [] }

const BENCH = {
  day: '2026-11-23',
  workoutTitle: 'Upper A',
  name: 'Bench press',
  sets: [
    { reps: 8, weightGrams: 60000, seconds: null },
    { reps: 6, weightGrams: 62500, seconds: null },
  ],
  bestSetIndex: 0,
}
const COUNTS = { exercises: 2, workouts: 2, metrics: 1 }

const HISTORY_URL = new RegExp(`/v1/coach/clients/${CLIENT_ID}/exercise-history`)

type Page = Partial<ExerciseHistoryPage>

/** Answers the history search; `asked` collects each request's query so a test can see what was sent. */
function serveHistory(answer: (q: URLSearchParams) => Page | 'fail', asked: URLSearchParams[] = []) {
  server.use(
    http.get(HISTORY_URL, ({ request }) => {
      const q = new URL(request.url).searchParams
      asked.push(q)
      const page = answer(q)
      if (page === 'fail') return HttpResponse.json({ error: { code: 'INTERNAL' } }, { status: 500 })
      const tab = (q.get('tab') ?? 'exercises') as ExerciseHistoryTab
      return HttpResponse.json({ tab, counts: COUNTS, hasMore: false, items: [], ...page })
    }),
  )
  return asked
}

function serve() {
  const calendar: ClientCalendar = {
    from: '2026-11-09',
    to: '2026-12-06',
    today: '2026-11-27',
    timeZone: 'Asia/Kolkata',
    visibleFrom: null,
    visibleTo: null,
    trainings: [],
    activities: [UPPER],
  }
  serveCalendarApi(calendar)
  const [item] = toItems([UPPER])
  server.use(
    http.get(`${ITEMS_URL}/a3/results`, () => HttpResponse.json(LOGGED)),
    http.get(`${ITEMS_URL}/a3/conversation`, () => HttpResponse.json(EMPTY)),
    http.get(`${ITEMS_URL}/a3`, () => HttpResponse.json({ item })),
  )
}

async function openHistory() {
  mockMe(headCoach)
  serveClient()
  serve()
  renderApp(`/clients/${CLIENT_ID}/calendar`, createFakeAuth({ accessToken: 'token', email: 'head@example.test' }))
  await screen.findByRole('region', { name: 'Week of 23 – 29 Nov' })
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'Open Upper A' }))
  const drawer = await screen.findByRole('dialog', { name: 'Upper A' })
  await user.click(await within(drawer).findByRole('button', { name: 'History of Bench press' }))
  const dialog = await screen.findByRole('dialog', { name: 'Search workout history & metrics' })
  return { user, dialog }
}

describe('exercise history dialog', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-27T05:00:00Z'))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('opens from the History icon of an exercise with its name typed, and lists each time it was logged', async () => {
    const asked = serveHistory(() => ({ items: [BENCH, { ...BENCH, day: '2026-11-16', workoutTitle: null }] }))
    const { dialog } = await openHistory()
    expect(within(dialog).getByRole('textbox', { name: 'Search exercises' })).toHaveValue('Bench press')
    const card = await within(dialog).findByRole('article', { name: 'Bench press, Mon, 23 Nov 2026' })
    expect(within(card).getByText('Upper A')).toBeInTheDocument()
    expect(within(card).getByText(/Set 1 · 60 kg × 8/)).toBeInTheDocument()
    expect(within(card).getByText(/Set 2 · 62.5 kg × 6/)).toBeInTheDocument()
    // the best set is said in words, not only marked with a colour
    expect(within(card).getByText('· best set')).toBeInTheDocument()
    expect(within(dialog).getByRole('tab', { name: /Exercise history/ })).toHaveTextContent('2')
    expect(asked[0]?.get('q')).toBe('Bench press')
    expect(asked[0]?.get('exact')).toBe('0')
    expect(within(dialog).getByText(/^Close match/)).toBeInTheDocument()
  })

  it('searches again when the text changes, and the Exact match switch asks for an exact match', async () => {
    const asked = serveHistory(() => ({ items: [BENCH] }))
    const { user, dialog } = await openHistory()
    await within(dialog).findByRole('article', { name: /Bench press/ })
    await user.clear(within(dialog).getByRole('textbox', { name: 'Search exercises' }))
    await user.type(within(dialog).getByRole('textbox', { name: 'Search exercises' }), 'Dumble')
    await waitFor(() => expect(asked.some((q) => q.get('q') === 'Dumble')).toBe(true))
    await user.click(within(dialog).getByRole('switch', { name: 'Exact match only' }))
    await waitFor(() => expect(asked.some((q) => q.get('q') === 'Dumble' && q.get('exact') === '1')).toBe(true))
    expect(await within(dialog).findByText(/^Exact match: only exercises named exactly “Dumble”/)).toBeInTheDocument()
  })

  it('shows the Workouts and Metrics tabs, each loaded when opened', async () => {
    const asked = serveHistory((q) =>
      q.get('tab') === 'workouts'
        ? { tab: 'workouts', items: [{ day: '2026-11-23', title: 'Upper A', names: ['Bench press'] }] }
        : q.get('tab') === 'metrics'
          ? {
              tab: 'metrics',
              items: [
                {
                  name: 'Bench press',
                  sessions: 3,
                  firstDay: '2026-11-09',
                  lastDay: '2026-11-23',
                  bestSet: { weightGrams: 60000, reps: 8, day: '2026-11-23' },
                  estimatedOneRepMaxGrams: 76000,
                  topWeightFirstGrams: 55000,
                  topWeightLastGrams: 62500,
                },
              ],
            }
          : { items: [BENCH] },
    )
    const { user, dialog } = await openHistory()
    await within(dialog).findByRole('article', { name: /Bench press/ })
    expect(asked.every((q) => q.get('tab') === 'exercises')).toBe(true)

    await user.click(within(dialog).getByRole('tab', { name: /Workouts/ }))
    expect(await within(dialog).findByText('Matched: Bench press')).toBeInTheDocument()

    await user.click(within(dialog).getByRole('tab', { name: /Metrics/ }))
    const card = await within(dialog).findByRole('article', { name: 'Bench press metrics' })
    expect(within(card).getByText('60 kg × 8')).toBeInTheDocument()
    expect(within(card).getByText('76 kg')).toBeInTheDocument()
    expect(within(card).getByText('+7.5 kg')).toBeInTheDocument()
    expect(within(card).getByText('now 62.5 kg, since 9 Nov')).toBeInTheDocument()
  })

  it('says so when nothing matches, with the tip for the current mode', async () => {
    serveHistory(() => ({ counts: { exercises: 0, workouts: 0, metrics: 0 }, items: [] }))
    const { user, dialog } = await openHistory()
    expect(await within(dialog).findByText('No matches for “Bench press”')).toBeInTheDocument()
    expect(within(dialog).getByText('Try fewer letters, or another name for the exercise.')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('switch', { name: 'Exact match only' }))
    expect(
      await within(dialog).findByText('Exact match is on. Turn it off to find close matches and typos.'),
    ).toBeInTheDocument()
  })

  it('offers Show more when there are more results', async () => {
    const asked = serveHistory((q) =>
      q.get('offset') === '0'
        ? { items: [BENCH], hasMore: true }
        : { items: [{ ...BENCH, day: '2026-11-16' }], hasMore: false },
    )
    const { user, dialog } = await openHistory()
    await within(dialog).findByRole('article', { name: /23 Nov/ })
    await user.click(within(dialog).getByRole('button', { name: 'Show more' }))
    expect(await within(dialog).findByRole('article', { name: /16 Nov/ })).toBeInTheDocument()
    expect(asked.some((q) => q.get('offset') === '20')).toBe(true)
    expect(within(dialog).queryByRole('button', { name: 'Show more' })).not.toBeInTheDocument()
  })

  it('shows an error with Retry when the search fails', async () => {
    let fail = true
    serveHistory(() => (fail ? 'fail' : { items: [BENCH] }))
    const { user, dialog } = await openHistory()
    expect(await within(dialog).findByText('We could not load the history')).toBeInTheDocument()
    fail = false
    await user.click(within(dialog).getByRole('button', { name: 'Retry' }))
    expect(await within(dialog).findByRole('article', { name: /Bench press/ })).toBeInTheDocument()
  })

  it('closes back to the workout drawer, and has no accessibility violations', async () => {
    serveHistory(() => ({ items: [BENCH] }))
    const { user, dialog } = await openHistory()
    await within(dialog).findByRole('article', { name: /Bench press/ })
    expect(await axe(dialog)).toHaveNoViolations()
    await user.click(within(dialog).getByRole('button', { name: 'Close' }))
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Search workout history & metrics' })).not.toBeInTheDocument(),
    )
    expect(screen.getByRole('dialog', { name: 'Upper A' })).toBeInTheDocument()
  })
})
