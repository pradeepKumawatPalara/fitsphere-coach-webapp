import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { toast } from 'sonner'

import { createFakeAuth } from '@/test/fake-auth'
import { CLIENT_ID, serveClient } from '@/test/client-fixtures'
import { headCoach, mockMe, renderApp } from '@/test/render-app'
import { server } from '@/test/server'
import type { CalendarActivity, ClientCalendar } from '@/lib/api'
import { activity, ITEMS_URL, serveCalendarApi, toItems } from '@/test/calendar-fixtures'
import { UNDO_MS, undoWindow } from './use-calendar-actions'

// Task D06.3: add, edit, move, copy, delete and publish on the client calendar, over the calendar API (CW-ADR-037).
const ENTRIES_URL = ITEMS_URL

function serveCalendar(activities: CalendarActivity[]) {
  const calendar: ClientCalendar = {
    from: '2026-11-09',
    to: '2026-12-06',
    today: '2026-11-27',
    timeZone: 'Asia/Kolkata',
    visibleFrom: null,
    visibleTo: null,
    trainings: [],
    activities,
  }
  serveCalendarApi(calendar)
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
    // The Undo window is a real timer: at its normal 6 s a slow runner (CI) could let it run out between the click on
    // Delete and the click on Undo, and the server would be asked to delete. Minutes make that impossible; Undo
    // clears the timer, so a test never waits for it.
    undoWindow.ms = 10 * 60_000
  })
  afterEach(() => {
    undoWindow.ms = UNDO_MS
    // the toasts live in a module, not in the rendered page: clear them so the next test starts with none
    toast.dismiss()
    vi.useRealTimers()
  })

  it('adds a rest day with a note to an empty day', async () => {
    serveCalendar([])
    let sent: unknown
    server.use(
      http.post(ENTRIES_URL, async ({ request }) => {
        sent = await request.json()
        return HttpResponse.json({ item: { id: 'n1' } }, { status: 201 })
      }),
    )
    await openCalendar()
    const user = userEvent.setup()
    const day = screen.getByRole('group', { name: 'SAT 28 Nov' })
    await user.click(within(day).getByRole('menuitem', { name: 'Rest day' }))
    await user.type(within(day).getByLabelText(/Note for/), 'Easy walk')
    await user.click(within(day).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(sent).toEqual({ day: '2026-11-28', type: 'rest', content: { coachNote: 'Easy walk' } }))
  })

  it('adds a workout from the side drawer as a draft the client cannot see', async () => {
    serveCalendar([])
    let sent: unknown
    const published: string[] = []
    server.use(
      http.post(ENTRIES_URL, async ({ request }) => {
        sent = await request.json()
        return HttpResponse.json({ item: { id: 'n1', state: 'draft' } }, { status: 201 })
      }),
      http.post(`${ENTRIES_URL}/n1/publish`, () => {
        published.push('n1')
        return HttpResponse.json({ item: { id: 'n1', state: 'published' } })
      }),
    )
    await openCalendar()
    const user = userEvent.setup()
    const day = screen.getByRole('group', { name: 'MON 30 Nov' })
    await user.click(within(day).getByRole('menuitem', { name: 'Workout' }))
    const drawer = await screen.findByRole('dialog', { name: 'New workout' })
    await user.type(within(drawer).getByLabelText('Workout name'), 'Full body')
    await user.click(within(drawer).getByRole('button', { name: 'Save' }))
    await waitFor(() =>
      expect(sent).toEqual({
        day: '2026-11-30',
        type: 'workout',
        content: { name: 'Full body', coachNote: null, warmup: null, cooldown: null, weightUnit: 'kg', exercises: [] },
      }),
    )
    // the drawer closes, and the toast offers to publish the draft
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'New workout' })).not.toBeInTheDocument())
    expect(await screen.findByText('Saved Full body as a draft. The client cannot see it yet.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Publish' }))
    await waitFor(() => expect(published).toEqual(['n1']))
  })

  it('keeps the workout drawer open with the coach\'s changes when the server refuses', async () => {
    serveCalendar([])
    server.use(
      http.post(ENTRIES_URL, () =>
        HttpResponse.json({ error: { code: 'CLIENT_ARCHIVED', message: 'x' } }, { status: 409 }),
      ),
    )
    await openCalendar()
    const user = userEvent.setup()
    const day = screen.getByRole('group', { name: 'MON 30 Nov' })
    await user.click(within(day).getByRole('menuitem', { name: 'Workout' }))
    const drawer = await screen.findByRole('dialog', { name: 'New workout' })
    await user.type(within(drawer).getByLabelText('Workout name'), 'Full body')
    await user.click(within(drawer).getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('This client is archived. Restore them first.')).toBeInTheDocument()
    expect(within(drawer).getByLabelText('Workout name')).toHaveValue('Full body')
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
        return HttpResponse.json({ item: { id: 'a3' } })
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
        HttpResponse.json({ error: { code: 'WORKOUT_DONE', message: 'x' } }, { status: 409 }),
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

  it('lets a workout the client finished be edited and copied, but not moved or deleted', async () => {
    const lower = activity({ id: 'a1', day: '2026-11-25', title: 'Lower A', status: 'done' })
    serveCalendar([lower])
    server.use(http.get(`${ENTRIES_URL}/a1`, () => HttpResponse.json({ item: toItems([lower])[0] })))
    await openCalendar()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Actions for Lower A' }))
    expect(await screen.findByRole('menuitem', { name: 'Copy to…' })).toBeInTheDocument()
    for (const name of ['Move to…', 'Delete']) {
      expect(screen.queryByRole('menuitem', { name })).not.toBeInTheDocument()
    }
    await user.click(screen.getByRole('menuitem', { name: 'Edit' }))
    const drawer = await screen.findByRole('dialog', { name: 'Edit Lower A' })
    expect(await within(drawer).findByLabelText('Workout name')).toHaveValue('Lower A')
  })

  it('keeps Paste off until something is copied, then pastes it on another day', async () => {
    serveCalendar([activity({ id: 'a3', day: '2026-11-27', title: 'Upper A' })])
    let sent: unknown
    server.use(
      http.post(`${ENTRIES_URL}/copy`, async ({ request }) => {
        sent = await request.json()
        return HttpResponse.json({ items: [{ id: 'c1' }] }, { status: 201 })
      }),
    )
    await openCalendar()
    const user = userEvent.setup()
    const target = screen.getByRole('group', { name: 'SAT 28 Nov' })
    expect(within(target).getByRole('menuitem', { name: 'Paste' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Actions for Upper A' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Copy' }))
    await user.click(within(target).getByRole('menuitem', { name: 'Paste' }))
    await waitFor(() => expect(sent).toEqual({ ids: ['a3'], toDay: '2026-11-28' }))
  })

  it('selects several entries and moves them to one day, one after the other', async () => {
    serveCalendar([
      activity({ id: 'a3', day: '2026-11-27', title: 'Upper A' }),
      activity({ id: 'a5', day: '2026-12-01', title: 'Lower B' }),
    ])
    const moved: string[] = []
    server.use(
      http.post(`${ENTRIES_URL}/:id/move`, async ({ request, params }) => {
        moved.push(`${String(params.id)} ${JSON.stringify(await request.json())}`)
        return HttpResponse.json({ item: { id: String(params.id) } })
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
    await waitFor(() => expect(moved).toEqual(['a3 {"day":"2026-12-03"}', 'a5 {"day":"2026-12-03"}']))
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

  it('deletes a selection only after the undo time, and Undo cancels it', async () => {
    serveCalendar([
      activity({ id: 'a3', day: '2026-11-27', title: 'Upper A' }),
      activity({ id: 'a5', day: '2026-12-01', title: 'Lower B' }),
    ])
    let deleted = 0
    server.use(
      http.delete(`${ENTRIES_URL}/:id`, () => {
        deleted += 1
        return new HttpResponse(null, { status: 204 })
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
    expect(deleted).toBe(0)
  })

  it('copies a day to another day', async () => {
    serveCalendar([activity({ id: 'a3', day: '2026-11-27', title: 'Upper A' })])
    let sent: unknown
    server.use(
      http.post(`${ENTRIES_URL}/copy`, async ({ request }) => {
        sent = await request.json()
        return HttpResponse.json({ items: [{ id: 'c1' }] }, { status: 201 })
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
    await waitFor(() => expect(sent).toEqual({ ids: ['a3'], offsetDays: 7 }))
    expect(await screen.findByText('Copied 1 entry to FRI 4 Dec')).toBeInTheDocument()
  })

  it('copies a week, defaulting to the next week, and only offers it for a week that has entries', async () => {
    serveCalendar([activity({ id: 'a3', day: '2026-11-27', title: 'Upper A' })])
    let sent: unknown
    server.use(
      http.post(`${ENTRIES_URL}/copy`, async ({ request }) => {
        sent = await request.json()
        return HttpResponse.json({ items: [{ id: 'c1' }] }, { status: 201 })
      }),
    )
    await openCalendar()
    const user = userEvent.setup()
    expect(screen.getAllByRole('button', { name: /^Copy week to…/ })).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: /^Copy week to…, 23 – 29 Nov/ }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByLabelText('Week starting')).toHaveValue('2026-11-30')
    await user.click(within(dialog).getByRole('button', { name: 'Copy week' }))
    await waitFor(() => expect(sent).toEqual({ ids: ['a3'], offsetDays: 7 }))
  })

  it('marks a draft and an entry with unpublished changes in words', async () => {
    serveCalendar([
      activity({ id: 'a3', day: '2026-11-27', title: 'Upper A', state: 'draft' }),
      activity({ id: 'a5', day: '2026-12-01', title: 'Lower B', state: 'changed' }),
      activity({ id: 'a6', day: '2026-11-28', type: 'rest', state: 'draft', coachNote: 'Walk' }),
    ])
    await openCalendar()
    expect(within(await screen.findByRole('article', { name: /Upper A/ })).getByText('Draft')).toBeInTheDocument()
    expect(within(screen.getByRole('article', { name: /Lower B/ })).getByText('Unpublished changes')).toBeInTheDocument()
    expect(within(screen.getByRole('group', { name: 'SAT 28 Nov' })).getByText('Draft')).toBeInTheDocument()
  })

  it('publishes a draft, and offers Publish and Discard only where they apply', async () => {
    serveCalendar([
      activity({ id: 'a3', day: '2026-11-27', title: 'Upper A', state: 'draft' }),
      activity({ id: 'a5', day: '2026-12-01', title: 'Lower B', state: 'changed' }),
      activity({ id: 'a7', day: '2026-12-02', title: 'Pull', state: 'published' }),
    ])
    let published = 0
    server.use(
      http.post(`${ENTRIES_URL}/a3/publish`, () => {
        published += 1
        return HttpResponse.json({ item: { id: 'a3' } })
      }),
    )
    await openCalendar()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Actions for Pull' }))
    expect(await screen.findByRole('menuitem', { name: 'Copy' })).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: /^Publish/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: 'Discard changes' })).not.toBeInTheDocument()
    await user.keyboard('{Escape}')
    await user.click(screen.getByRole('button', { name: 'Actions for Lower B' }))
    expect(await screen.findByRole('menuitem', { name: 'Publish changes' })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: 'Discard changes' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    await user.click(screen.getByRole('button', { name: 'Actions for Upper A' }))
    expect(screen.queryByRole('menuitem', { name: 'Discard changes' })).not.toBeInTheDocument()
    await user.click(await screen.findByRole('menuitem', { name: 'Publish' }))
    await waitFor(() => expect(published).toBe(1))
    expect(await screen.findByText(/Published Upper A/)).toBeInTheDocument()
  })

  it('discards the unpublished changes of a published entry', async () => {
    serveCalendar([activity({ id: 'a5', day: '2026-12-01', title: 'Lower B', state: 'changed' })])
    let discarded = 0
    server.use(
      http.post(`${ENTRIES_URL}/a5/discard`, () => {
        discarded += 1
        return HttpResponse.json({ item: { id: 'a5' } })
      }),
    )
    await openCalendar()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Actions for Lower B' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Discard changes' }))
    await waitFor(() => expect(discarded).toBe(1))
  })

  it('publishes the ticked drafts from the selection bar', async () => {
    serveCalendar([
      activity({ id: 'a3', day: '2026-11-27', title: 'Upper A', state: 'draft' }),
      activity({ id: 'a5', day: '2026-12-01', title: 'Lower B', state: 'published' }),
    ])
    const published: string[] = []
    server.use(
      http.post(`${ENTRIES_URL}/:id/publish`, ({ params }) => {
        published.push(String(params.id))
        return HttpResponse.json({ item: { id: String(params.id) } })
      }),
    )
    await openCalendar()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Select' }))
    expect(screen.getByRole('button', { name: 'Publish' })).toBeDisabled()
    await user.click(screen.getByRole('checkbox', { name: 'Select Lower B' }))
    expect(screen.getByRole('button', { name: 'Publish' })).toBeDisabled() // already published
    await user.click(screen.getByRole('checkbox', { name: 'Select Upper A' }))
    await user.click(screen.getByRole('button', { name: 'Publish' }))
    await waitFor(() => expect(published).toEqual(['a3']))
  })

  it('edits a workout in the side drawer by reading the item and sending all of it back', async () => {
    const upper = activity({ id: 'a3', day: '2026-11-27', title: 'Upper A', coachNote: 'Strict' })
    serveCalendar([upper])
    let sent: unknown
    server.use(
      http.get(`${ENTRIES_URL}/a3`, () => HttpResponse.json({ item: toItems([upper])[0] })),
      http.put(`${ENTRIES_URL}/a3`, async ({ request }) => {
        sent = await request.json()
        return HttpResponse.json({ item: { id: 'a3' } })
      }),
    )
    await openCalendar()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Actions for Upper A' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Edit' }))
    const drawer = await screen.findByRole('dialog', { name: 'Edit Upper A' })
    const name = await within(drawer).findByLabelText('Workout name')
    expect(name).toHaveValue('Upper A')
    await user.clear(name)
    await user.type(name, 'Upper B')
    await user.click(within(drawer).getByRole('button', { name: 'Save' }))
    await waitFor(() =>
      expect(sent).toEqual({ name: 'Upper B', coachNote: 'Strict', warmup: null, cooldown: null, weightUnit: 'kg', exercises: [] }),
    )
  })
})
