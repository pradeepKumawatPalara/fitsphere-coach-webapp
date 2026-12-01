import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'

import { createFakeAuth } from '@/test/fake-auth'
import { CLIENT_ID, serveClient } from '@/test/client-fixtures'
import { API, headCoach, mockMe, renderApp } from '@/test/render-app'
import { server } from '@/test/server'
import type { CalendarActivity, ClientCalendar } from '@/lib/api'

// Task D06.3: add, edit, move, copy and delete on the client calendar, over the entries API (D05.4).
const CALENDAR_URL = `${API}/v1/coach/clients/${CLIENT_ID}/calendar/overview`
const ENTRIES_URL = `${API}/v1/coach/clients/${CLIENT_ID}/calendar/entries`

const activity = (over: Partial<CalendarActivity> & { id: string; day: string }): CalendarActivity => ({
  type: 'workout',
  position: 0,
  title: null,
  status: 'planned',
  movedFromDay: null,
  coachNote: null,
  trainingId: null,
  commentCount: 0,
  exercises: [],
  ...over,
})

function serveCalendar(activities: CalendarActivity[]) {
  const calendar: ClientCalendar = {
    from: '2026-11-09',
    to: '2026-12-06',
    today: '2026-11-27',
    timeZone: 'Asia/Kolkata',
    trainings: [],
    activities,
  }
  server.use(http.get(CALENDAR_URL, () => HttpResponse.json(calendar)))
}

async function openCalendar() {
  mockMe(headCoach)
  serveClient()
  renderApp(
    `/clients/${CLIENT_ID}/calendar`,
    createFakeAuth({ accessToken: 'token', email: 'head@example.test' }),
  )
  await screen.findByRole('region', { name: 'Week of 23 – 29 Nov' })
}

// The fake clock stands still, and the calendar notices new data by its time stamp; let a second pass.
const tick = () => vi.setSystemTime(new Date(Date.now() + 1000))

async function moveTo(user: ReturnType<typeof userEvent.setup>, title: string, day: string) {
  await user.click(screen.getByRole('button', { name: `Actions for ${title}` }))
  await user.click(await screen.findByRole('menuitem', { name: 'Move to…' }))
  const dialog = await screen.findByRole('dialog')
  const field = within(dialog).getByLabelText('Day')
  await user.clear(field)
  await user.type(field, day)
  await user.click(within(dialog).getByRole('button', { name: 'Move' }))
}

describe('calendar actions', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-27T05:00:00Z'))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('adds a rest day with a note to an empty day', async () => {
    serveCalendar([])
    let sent: unknown
    server.use(
      http.post(ENTRIES_URL, async ({ request }) => {
        sent = await request.json()
        return HttpResponse.json({ entry: { id: 'n1' } }, { status: 201 })
      }),
    )
    await openCalendar()
    const user = userEvent.setup()
    const day = screen.getByRole('group', { name: 'SAT 28 Nov' })
    await user.click(within(day).getByRole('menuitem', { name: 'Rest day' }))
    await user.type(within(day).getByLabelText(/Note for/), 'Easy walk')
    await user.click(within(day).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(sent).toEqual({ day: '2026-11-28', type: 'rest', coachNote: 'Easy walk' }))
  })

  it('adds a workout as a named draft', async () => {
    serveCalendar([])
    let sent: unknown
    server.use(
      http.post(ENTRIES_URL, async ({ request }) => {
        sent = await request.json()
        return HttpResponse.json({ entry: { id: 'n1' } }, { status: 201 })
      }),
    )
    await openCalendar()
    const user = userEvent.setup()
    const day = screen.getByRole('group', { name: 'MON 30 Nov' })
    await user.click(within(day).getByRole('menuitem', { name: 'Workout' }))
    await user.type(within(day).getByLabelText('Workout name'), 'Full body')
    await user.click(within(day).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(sent).toEqual({ day: '2026-11-30', type: 'workout', title: 'Full body' }))
  })

  it('keeps the form open and says why when the server refuses', async () => {
    serveCalendar([])
    server.use(
      http.post(ENTRIES_URL, () =>
        HttpResponse.json({ error: { code: 'CLIENT_ARCHIVED', message: 'x' } }, { status: 409 }),
      ),
    )
    await openCalendar()
    const user = userEvent.setup()
    const day = screen.getByRole('group', { name: 'SAT 28 Nov' })
    await user.click(within(day).getByRole('menuitem', { name: 'Rest day' }))
    await user.click(within(day).getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('This client is archived. Restore them first.')).toBeInTheDocument()
    expect(within(day).getByRole('button', { name: 'Save' })).toBeInTheDocument()
  })

  it('moves a workout to a chosen day, with no drag', async () => {
    serveCalendar([activity({ id: 'a3', day: '2026-11-27', title: 'Upper A' })])
    let sent: unknown
    server.use(
      http.post(`${ENTRIES_URL}/a3/move`, async ({ request }) => {
        sent = await request.json()
        return HttpResponse.json({ entry: { id: 'a3' } })
      }),
    )
    await openCalendar()
    await moveTo(userEvent.setup(), 'Upper A', '2026-12-01')
    await waitFor(() => expect(sent).toEqual({ day: '2026-12-01' }))
    expect(await screen.findByText('Moved Upper A to TUE 1 Dec')).toBeInTheDocument()
  })

  it('puts the card back, and says so, when a move is refused', async () => {
    serveCalendar([activity({ id: 'a3', day: '2026-11-27', title: 'Upper A' })])
    server.use(
      http.post(`${ENTRIES_URL}/a3/move`, () =>
        HttpResponse.json({ error: { code: 'ENTRY_LOCKED', message: 'x' } }, { status: 409 }),
      ),
    )
    await openCalendar()
    await moveTo(userEvent.setup(), 'Upper A', '2026-12-01')
    expect(
      await screen.findByText('The client already finished this workout, so it cannot be changed.'),
    ).toBeInTheDocument()
    await userEvent.setup().click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
    expect(within(screen.getByRole('group', { name: 'FRI 27 Nov' })).getByText('Upper A')).toBeInTheDocument()
  })

  it('hides a deleted workout at once and brings it back with Undo, without calling the server', async () => {
    serveCalendar([activity({ id: 'a3', day: '2026-11-27', title: 'Upper A' })])
    let deleted = false
    server.use(
      http.delete(`${ENTRIES_URL}/a3`, () => {
        deleted = true
        return new HttpResponse(null, { status: 204 })
      }),
    )
    await openCalendar()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Actions for Upper A' }))
    tick()
    await user.click(await screen.findByRole('menuitem', { name: 'Delete' }))
    await waitFor(() => expect(screen.queryByRole('article', { name: /Upper A/ })).not.toBeInTheDocument())
    tick()
    await user.click(await screen.findByRole('button', { name: 'Undo' }))
    expect(await screen.findByRole('article', { name: /Upper A/ })).toBeInTheDocument()
    expect(deleted).toBe(false)
  })

  it('offers only Copy and Copy to… for a workout the client finished', async () => {
    serveCalendar([activity({ id: 'a1', day: '2026-11-25', title: 'Lower A', status: 'done' })])
    await openCalendar()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Actions for Lower A' }))
    expect(await screen.findByRole('menuitem', { name: 'Copy to…' })).toBeInTheDocument()
    for (const name of ['Edit', 'Move to…', 'Delete']) {
      expect(screen.queryByRole('menuitem', { name })).not.toBeInTheDocument()
    }
  })

  it('keeps Paste off until something is copied, then pastes it on another day', async () => {
    serveCalendar([activity({ id: 'a3', day: '2026-11-27', title: 'Upper A' })])
    let sent: unknown
    server.use(
      http.post(`${ENTRIES_URL}/a3/copy`, async ({ request }) => {
        sent = await request.json()
        return HttpResponse.json({ entry: { id: 'c1' } }, { status: 201 })
      }),
    )
    await openCalendar()
    const user = userEvent.setup()
    const target = screen.getByRole('group', { name: 'SAT 28 Nov' })
    expect(within(target).getByRole('menuitem', { name: 'Paste' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Actions for Upper A' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Copy' }))
    await user.click(within(target).getByRole('menuitem', { name: 'Paste' }))
    await waitFor(() => expect(sent).toEqual({ day: '2026-11-28' }))
  })

  it('selects several entries and moves them to one day in a single call', async () => {
    serveCalendar([
      activity({ id: 'a3', day: '2026-11-27', title: 'Upper A' }),
      activity({ id: 'a5', day: '2026-12-01', title: 'Lower B' }),
    ])
    let sent: unknown
    server.use(
      http.post(`${ENTRIES_URL}/bulk`, async ({ request }) => {
        sent = await request.json()
        return HttpResponse.json({ count: 2, ids: [] })
      }),
    )
    await openCalendar()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Select' }))
    expect(screen.getByRole('button', { name: 'Move to…' })).toBeDisabled()
    await user.click(screen.getByRole('checkbox', { name: 'Select Upper A' }))
    await user.click(screen.getByRole('checkbox', { name: 'Select Lower B' }))
    expect(screen.getByText('2 selected')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Move to…' }))
    const dialog = await screen.findByRole('dialog')
    const field = within(dialog).getByLabelText('Day')
    await user.clear(field)
    await user.type(field, '2026-12-03')
    await user.click(within(dialog).getByRole('button', { name: 'Move' }))
    await waitFor(() => expect(sent).toEqual({ action: 'move', ids: ['a3', 'a5'], day: '2026-12-03' }))
    expect(await screen.findByText('Moved 2 entries to THU 3 Dec')).toBeInTheDocument()
  })

  it('lets a finished workout be copied in a selection but not moved or deleted', async () => {
    serveCalendar([activity({ id: 'a1', day: '2026-11-25', title: 'Lower A', status: 'done' })])
    await openCalendar()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Select' }))
    await user.click(screen.getByRole('checkbox', { name: 'Select Lower A' }))
    expect(screen.getByRole('button', { name: 'Copy to…' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Move to…' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Delete' })).toBeDisabled()
  })

  it('deletes a selection after the undo time, in one call, and Undo cancels it', async () => {
    serveCalendar([
      activity({ id: 'a3', day: '2026-11-27', title: 'Upper A' }),
      activity({ id: 'a5', day: '2026-12-01', title: 'Lower B' }),
    ])
    let deleted: unknown
    server.use(
      http.post(`${ENTRIES_URL}/bulk`, async ({ request }) => {
        deleted = await request.json()
        return HttpResponse.json({ count: 2, ids: [] })
      }),
    )
    await openCalendar()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Select' }))
    await user.click(screen.getByRole('checkbox', { name: 'Select Upper A' }))
    await user.click(screen.getByRole('checkbox', { name: 'Select Lower B' }))
    tick()
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(screen.queryByRole('article', { name: /Upper A/ })).not.toBeInTheDocument())
    tick()
    await user.click(await screen.findByRole('button', { name: 'Undo' }))
    expect(await screen.findByRole('article', { name: /Upper A/ })).toBeInTheDocument()
    expect(deleted).toBeUndefined()
  })

  it('copies a day to another day', async () => {
    serveCalendar([activity({ id: 'a3', day: '2026-11-27', title: 'Upper A' })])
    let sent: unknown
    server.use(
      http.post(`${ENTRIES_URL}/copy-days`, async ({ request }) => {
        sent = await request.json()
        return HttpResponse.json({ count: 1, ids: ['c1'] })
      }),
    )
    await openCalendar()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Actions for FRI 27 Nov' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Copy day to…' }))
    const dialog = await screen.findByRole('dialog')
    const field = within(dialog).getByLabelText('Day')
    await user.clear(field)
    await user.type(field, '2026-12-04')
    await user.click(within(dialog).getByRole('button', { name: 'Copy' }))
    await waitFor(() => expect(sent).toEqual({ fromDay: '2026-11-27', days: 1, toDay: '2026-12-04' }))
    expect(await screen.findByText('Copied 1 entry to FRI 4 Dec')).toBeInTheDocument()
  })

  it('copies a week, defaulting to the next week, and only offers it for a week that has entries', async () => {
    serveCalendar([activity({ id: 'a3', day: '2026-11-27', title: 'Upper A' })])
    let sent: unknown
    server.use(
      http.post(`${ENTRIES_URL}/copy-days`, async ({ request }) => {
        sent = await request.json()
        return HttpResponse.json({ count: 0, ids: [] })
      }),
    )
    await openCalendar()
    const user = userEvent.setup()
    expect(screen.getAllByRole('button', { name: /^Copy week to…/ })).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: /^Copy week to…, 23 – 29 Nov/ }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByLabelText('Week starting')).toHaveValue('2026-11-30')
    await user.click(within(dialog).getByRole('button', { name: 'Copy week' }))
    await waitFor(() => expect(sent).toEqual({ fromDay: '2026-11-23', days: 7, toDay: '2026-11-30' }))
  })
})
