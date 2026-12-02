import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { axe } from 'vitest-axe'

import { createFakeAuth } from '@/test/fake-auth'
import { CLIENT_ID, serveClient } from '@/test/client-fixtures'
import { HABITS_URL, habit, serveCalendarApi, serveHabits } from '@/test/calendar-fixtures'
import { headCoach, mockMe, renderApp } from '@/test/render-app'
import { server } from '@/test/server'
import type { Habit, HabitEntry } from '@/lib/api'

// D08.2 (CW-D-42): habits on the client calendar: the Habit option in the add menu, the assign drawer, the habit
// cards in the day columns (boards "02g · Habit · 1 to 3") and their menu.

const WATER = habit({ id: 'h1' })
const ENTRIES: HabitEntry[] = [
  { habitId: 'h1', day: '2026-11-23', value: 3, status: 'met' },
  { habitId: 'h1', day: '2026-11-24', value: 2.2, status: 'under' },
  { habitId: 'h1', day: '2026-11-27', value: 1.5, status: 'due' },
  { habitId: 'h1', day: '2026-11-28', value: null, status: 'planned' },
]

function serveCalendar() {
  serveCalendarApi({
    from: '2026-11-09',
    to: '2026-12-06',
    today: '2026-11-27',
    timeZone: 'Asia/Kolkata',
    visibleFrom: null,
    visibleTo: null,
    trainings: [],
    activities: [],
  })
}

function openCalendar() {
  mockMe(headCoach)
  serveClient()
  return renderApp(
    `/clients/${CLIENT_ID}/calendar`,
    createFakeAuth({ accessToken: 'token', email: 'head@example.test' }),
  )
}

// The fake clock stands still, and the calendar notices new data by its time stamp; let a second pass.
const tick = () => vi.setSystemTime(new Date(Date.now() + 1000))

const day = (name: string) => screen.getByRole('group', { name })
const openMenu = async (
  user: ReturnType<typeof userEvent.setup>,
  inDay: string,
  name: string,
  item: string,
) => {
  await user.click(within(day(inDay)).getByRole('button', { name: `Actions for ${name}` }))
  await user.click(await screen.findByRole('menuitem', { name: item }))
}

describe('habits on the client calendar', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-27T05:00:00Z'))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('shows each habit in its day like a workout card, with its status in words', async () => {
    serveCalendar()
    serveHabits({ habits: [WATER], entries: ENTRIES })
    openCalendar()
    await screen.findByRole('region', { name: 'Week of 23 – 29 Nov' })
    expect(await within(day('MON 23 Nov')).findByRole('article', { name: 'Water, Met' })).toBeInTheDocument()
    expect(within(day('TUE 24 Nov')).getByRole('article', { name: 'Water, Under' })).toBeInTheDocument()
    expect(within(day('FRI 27 Nov')).getByRole('article', { name: 'Water, Due today' })).toBeInTheDocument()
    expect(within(day('SAT 28 Nov')).getByRole('article', { name: 'Water, Planned' })).toBeInTheDocument()
    // what the client logged against the target, or what the habit asks for while nothing is logged
    expect(within(day('TUE 24 Nov')).getByText('2.2 of 3 litres')).toBeInTheDocument()
    expect(within(day('SAT 28 Nov')).getByText('3 litres ± 0.5 · daily')).toBeInTheDocument()
    // a day the habit does not touch has no card
    expect(within(day('WED 25 Nov')).queryByRole('article', { name: /Water/ })).not.toBeInTheDocument()
  })

  it('has Habit in the add menu of a day, opening the assign drawer with the day it was picked on', async () => {
    serveCalendar()
    openCalendar()
    await screen.findByRole('region', { name: 'Week of 23 – 29 Nov' })
    const user = userEvent.setup()
    await user.click(within(day('SAT 28 Nov')).getByRole('menuitem', { name: 'Habit' }))
    const drawer = await screen.findByRole('dialog', { name: 'Assign habit' })
    expect(within(drawer).getByLabelText('First day')).toHaveValue('2026-11-28')
    expect(within(drawer).getByLabelText('Habit name')).toHaveValue('')
  })

  it('assigns a habit from a quick pick, and the new card shows in the day', async () => {
    serveCalendar()
    const sample: { habits: Habit[]; entries: HabitEntry[] } = { habits: [], entries: [] }
    serveHabits(sample)
    let sent: unknown
    server.use(
      http.post(HABITS_URL, async ({ request }) => {
        sent = await request.json()
        sample.habits.push(habit({ id: 'h9', startDate: '2026-11-28', endDate: '2026-12-25' }))
        sample.entries.push({ habitId: 'h9', day: '2026-11-28', value: null, status: 'planned' })
        return HttpResponse.json({ habit: sample.habits[0] }, { status: 201 })
      }),
    )
    openCalendar()
    await screen.findByRole('region', { name: 'Week of 23 – 29 Nov' })
    const user = userEvent.setup()
    await user.click(within(day('SAT 28 Nov')).getByRole('menuitem', { name: 'Habit' }))
    const drawer = await screen.findByRole('dialog', { name: 'Assign habit' })
    await user.click(within(drawer).getByRole('button', { name: 'Water' }))
    expect(within(drawer).getByLabelText('Habit name')).toHaveValue('Water')
    expect(within(drawer).getByText('Counts as met between 2.5 and 3.5 litres')).toBeInTheDocument()
    tick()
    await user.click(within(drawer).getByRole('button', { name: 'Assign habit' }))
    await waitFor(() =>
      expect(sent).toEqual({
        name: 'Water',
        note: null,
        targetValue: 3,
        unit: 'litres',
        tolerance: 0.5,
        startDate: '2026-11-28',
        reminderTime: '20:00',
        repeatRule: 'daily',
        repeatWeeks: 4,
        endDate: null,
      }),
    )
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Assign habit' })).not.toBeInTheDocument(),
    )
    tick()
    expect(
      await within(day('SAT 28 Nov')).findByRole('article', { name: 'Water, Planned' }),
    ).toBeInTheDocument()
  })

  it('asks for what is missing and sends nothing until the form is complete', async () => {
    serveCalendar()
    let posts = 0
    server.use(
      http.post(HABITS_URL, () => {
        posts++
        return HttpResponse.json({}, { status: 201 })
      }),
    )
    openCalendar()
    await screen.findByRole('region', { name: 'Week of 23 – 29 Nov' })
    const user = userEvent.setup()
    await user.click(within(day('SAT 28 Nov')).getByRole('menuitem', { name: 'Habit' }))
    const drawer = await screen.findByRole('dialog', { name: 'Assign habit' })
    await user.click(within(drawer).getByRole('button', { name: 'Assign habit' }))
    expect(await within(drawer).findByText('Give the habit a name.')).toBeInTheDocument()
    expect(within(drawer).getByText('Enter the target, for example 3.')).toBeInTheDocument()
    await user.type(within(drawer).getByLabelText('Habit name'), 'Reading')
    await user.type(within(drawer).getByLabelText('Target'), '20')
    await user.type(within(drawer).getByLabelText('Weeks'), '60')
    await user.click(within(drawer).getByRole('button', { name: 'Assign habit' }))
    expect(
      await within(drawer).findByText('Use a whole number from 1 to 52, or leave it empty.'),
    ).toBeInTheDocument()
    expect(posts).toBe(0)
  })

  it('keeps the drawer open with what was typed when the server refuses', async () => {
    serveCalendar()
    server.use(
      http.post(HABITS_URL, () =>
        HttpResponse.json({ error: { code: 'CLIENT_ARCHIVED', message: 'x' } }, { status: 409 }),
      ),
    )
    openCalendar()
    await screen.findByRole('region', { name: 'Week of 23 – 29 Nov' })
    const user = userEvent.setup()
    await user.click(within(day('SAT 28 Nov')).getByRole('menuitem', { name: 'Habit' }))
    const drawer = await screen.findByRole('dialog', { name: 'Assign habit' })
    await user.click(within(drawer).getByRole('button', { name: 'Mobility' }))
    await user.click(within(drawer).getByRole('button', { name: 'Assign habit' }))
    expect(await screen.findByText('This client is archived. Restore them first.')).toBeInTheDocument()
    expect(within(drawer).getByLabelText('Habit name')).toHaveValue('Mobility')
  })

  it('edits a habit in the same drawer, filled in with what it has', async () => {
    serveCalendar()
    serveHabits({ habits: [WATER], entries: ENTRIES })
    let sent: unknown
    server.use(
      http.patch(`${HABITS_URL}/h1`, async ({ request }) => {
        sent = await request.json()
        return HttpResponse.json({ habit: WATER })
      }),
    )
    openCalendar()
    await screen.findByRole('region', { name: 'Week of 23 – 29 Nov' })
    const user = userEvent.setup()
    await within(day('MON 23 Nov')).findByRole('article', { name: 'Water, Met' })
    await openMenu(user, 'MON 23 Nov', 'Water', 'Edit habit')
    const drawer = await screen.findByRole('dialog', { name: 'Edit Water' })
    expect(within(drawer).getByLabelText('Habit name')).toHaveValue('Water')
    expect(within(drawer).getByLabelText('Target')).toHaveValue('3')
    expect(within(drawer).getByLabelText('Range ±')).toHaveValue('0.5')
    expect(within(drawer).getByLabelText('Weeks')).toHaveValue('4')
    // edit has no quick picks: the habit already exists
    expect(within(drawer).queryByRole('button', { name: 'Mobility' })).not.toBeInTheDocument()
    const target = within(drawer).getByLabelText('Target')
    await user.clear(target)
    await user.type(target, '3.5')
    await user.click(within(drawer).getByRole('button', { name: 'Save habit' }))
    await waitFor(() =>
      expect(sent).toEqual({
        name: 'Water',
        note: null,
        targetValue: 3.5,
        unit: 'litres',
        tolerance: 0.5,
        startDate: '2026-11-23',
        reminderTime: '20:00',
        repeatRule: 'daily',
        repeatWeeks: 4,
        endDate: null,
      }),
    )
  })

  it('moves a habit to a new start day and copies it to another, without dragging', async () => {
    serveCalendar()
    serveHabits({ habits: [WATER], entries: ENTRIES })
    let moved: unknown
    let copied: unknown
    server.use(
      http.patch(`${HABITS_URL}/h1`, async ({ request }) => {
        moved = await request.json()
        return HttpResponse.json({ habit: WATER })
      }),
      http.post(`${HABITS_URL}/h1/copy`, async ({ request }) => {
        copied = await request.json()
        return HttpResponse.json({ habit: WATER }, { status: 201 })
      }),
    )
    openCalendar()
    await screen.findByRole('region', { name: 'Week of 23 – 29 Nov' })
    const user = userEvent.setup()
    await within(day('MON 23 Nov')).findByRole('article', { name: 'Water, Met' })

    await openMenu(user, 'MON 23 Nov', 'Water', 'Move to…')
    let dialog = await screen.findByRole('dialog', { name: 'Move habit to…' })
    let field = within(dialog).getByLabelText('Starts on')
    await user.clear(field)
    await user.type(field, '2026-11-30')
    await user.click(within(dialog).getByRole('button', { name: 'Move' }))
    await waitFor(() => expect(moved).toEqual({ startDate: '2026-11-30' }))

    await openMenu(user, 'MON 23 Nov', 'Water', 'Copy to…')
    dialog = await screen.findByRole('dialog', { name: 'Copy habit to…' })
    field = within(dialog).getByLabelText('Starts on')
    await user.clear(field)
    await user.type(field, '2026-12-07')
    await user.click(within(dialog).getByRole('button', { name: 'Copy' }))
    await waitFor(() => expect(copied).toEqual({ startDate: '2026-12-07' }))
  })

  it('deletes a habit only after the coach confirms, because its logged values go with it', async () => {
    serveCalendar()
    serveHabits({ habits: [WATER], entries: ENTRIES })
    let deleted = 0
    server.use(
      http.delete(`${HABITS_URL}/h1`, () => {
        deleted++
        return new HttpResponse(null, { status: 204 })
      }),
    )
    openCalendar()
    await screen.findByRole('region', { name: 'Week of 23 – 29 Nov' })
    const user = userEvent.setup()
    await within(day('MON 23 Nov')).findByRole('article', { name: 'Water, Met' })

    await openMenu(user, 'MON 23 Nov', 'Water', 'Delete habit')
    let dialog = await screen.findByRole('dialog', { name: 'Delete Water?' })
    expect(within(dialog).getByText(/together with the values the client has logged/)).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(deleted).toBe(0)

    await openMenu(user, 'MON 23 Nov', 'Water', 'Delete habit')
    dialog = await screen.findByRole('dialog', { name: 'Delete Water?' })
    await user.click(within(dialog).getByRole('button', { name: 'Delete habit' }))
    await waitFor(() => expect(deleted).toBe(1))
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Delete Water?' })).not.toBeInTheDocument(),
    )
  })

  it('keeps the calendar and says so when the habits cannot be loaded, and loads them on Retry', async () => {
    serveCalendar()
    let fail = true
    server.use(
      http.get(HABITS_URL, () =>
        fail
          ? HttpResponse.json({ error: { code: 'X', message: 'x' } }, { status: 500 })
          : HttpResponse.json({
              from: '',
              to: '',
              today: '2026-11-27',
              timeZone: 'Asia/Kolkata',
              habits: [],
              entries: [],
            }),
      ),
    )
    openCalendar()
    expect(await screen.findByText('We could not load the habits.')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Week of 23 – 29 Nov' })).toBeInTheDocument()
    fail = false
    await userEvent.setup().click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(screen.queryByText('We could not load the habits.')).not.toBeInTheDocument())
  })

  it('opens the results of a habit from its card: the week, the run, the 30 days and what the client logged', async () => {
    serveCalendar()
    serveHabits({ habits: [WATER], entries: ENTRIES })
    openCalendar()
    await screen.findByRole('region', { name: 'Week of 23 – 29 Nov' })
    const user = userEvent.setup()
    await within(day('TUE 24 Nov')).findByRole('article', { name: 'Water, Under' })
    await user.click(within(day('TUE 24 Nov')).getByRole('button', { name: 'Results of Water' }))
    const drawer = await screen.findByRole('dialog', { name: 'Water results' })
    // the day it was opened from says so in the header, and again in the list of what was logged
    expect(await within(drawer).findAllByText('Under')).toHaveLength(2)
    expect(within(drawer).getByText('3 litres ± 0.5 · daily · reminder 8:00 pm')).toBeInTheDocument()
    // the week, Monday to Sunday, each day in words
    const week = within(drawer).getByRole('region', { name: 'This week' })
    expect(within(week).getByLabelText('MON 23 Nov: Met, 3 of 3 litres')).toBeInTheDocument()
    expect(within(week).getByLabelText('TUE 24 Nov: Under, 2.2 of 3 litres')).toBeInTheDocument()
    expect(within(week).getByLabelText('WED 25 Nov: Off day')).toBeInTheDocument()
    expect(within(week).getByLabelText('SAT 28 Nov: Planned')).toBeInTheDocument()
    // opened on the 24th: two days are over, one met, and the run ended on the miss
    expect(within(drawer).getByText('0 days')).toBeInTheDocument()
    expect(
      within(drawer).getByRole('img', {
        name: /Water over the last 30 days: 1 of 2 days met, target 2.5 to 3.5 litres/,
      }),
    ).toBeInTheDocument()
    const logged = within(drawer).getByRole('region', { name: 'What the client logged' })
    expect(within(logged).getByText('2.2 of 3 litres')).toBeInTheDocument()
    expect(within(logged).getByText('3 of 3 litres')).toBeInTheDocument()
  })

  it('opens the same results from the card menu, and Edit there goes on to the edit drawer', async () => {
    serveCalendar()
    serveHabits({ habits: [WATER], entries: ENTRIES })
    openCalendar()
    await screen.findByRole('region', { name: 'Week of 23 – 29 Nov' })
    const user = userEvent.setup()
    await within(day('MON 23 Nov')).findByRole('article', { name: 'Water, Met' })
    await openMenu(user, 'MON 23 Nov', 'Water', 'View results')
    const drawer = await screen.findByRole('dialog', { name: 'Water results' })
    await within(drawer).findByRole('region', { name: 'This week' })
    await user.click(within(drawer).getByRole('button', { name: 'Edit' }))
    expect(await screen.findByRole('dialog', { name: 'Edit Water' })).toBeInTheDocument()
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Water results' })).not.toBeInTheDocument(),
    )
  })

  it('deletes a habit from its results after confirming, and the results close with it', async () => {
    serveCalendar()
    serveHabits({ habits: [WATER], entries: ENTRIES })
    let deleted = 0
    server.use(
      http.delete(`${HABITS_URL}/h1`, () => {
        deleted++
        return new HttpResponse(null, { status: 204 })
      }),
    )
    openCalendar()
    await screen.findByRole('region', { name: 'Week of 23 – 29 Nov' })
    const user = userEvent.setup()
    await within(day('MON 23 Nov')).findByRole('article', { name: 'Water, Met' })
    await user.click(within(day('MON 23 Nov')).getByRole('button', { name: 'Results of Water' }))
    const drawer = await screen.findByRole('dialog', { name: 'Water results' })
    await within(drawer).findByRole('region', { name: 'This week' })
    await user.click(within(drawer).getByRole('button', { name: 'Delete' }))
    const dialog = await screen.findByRole('dialog', { name: 'Delete Water?' })
    await user.click(within(dialog).getByRole('button', { name: 'Delete habit' }))
    await waitFor(() => expect(deleted).toBe(1))
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Water results' })).not.toBeInTheDocument(),
    )
  })

  it('says when the results cannot be loaded, and loads them on Retry', async () => {
    serveCalendar()
    serveHabits({ habits: [WATER], entries: ENTRIES })
    openCalendar()
    await screen.findByRole('region', { name: 'Week of 23 – 29 Nov' })
    const user = userEvent.setup()
    await within(day('MON 23 Nov')).findByRole('article', { name: 'Water, Met' })
    let fail = true
    const sample = { habits: [WATER], entries: ENTRIES }
    server.use(
      http.get(HABITS_URL, ({ request }) => {
        const url = new URL(request.url)
        const from = url.searchParams.get('from') ?? ''
        const to = url.searchParams.get('to') ?? ''
        if (fail) return HttpResponse.json({ error: { code: 'X', message: 'x' } }, { status: 500 })
        const entries = sample.entries.filter((e) => e.day >= from && e.day <= to)
        return HttpResponse.json({
          from,
          to,
          today: '2026-11-27',
          timeZone: 'Asia/Kolkata',
          habits: sample.habits,
          entries,
        })
      }),
    )
    await user.click(within(day('MON 23 Nov')).getByRole('button', { name: 'Results of Water' }))
    const drawer = await screen.findByRole('dialog', { name: 'Water results' })
    expect(await within(drawer).findByText('We could not load the results')).toBeInTheDocument()
    fail = false
    await user.click(within(drawer).getByRole('button', { name: 'Retry' }))
    expect(await within(drawer).findByRole('region', { name: 'This week' })).toBeInTheDocument()
  })

  it('has no accessibility violations with the results drawer open', async () => {
    serveCalendar()
    serveHabits({ habits: [WATER], entries: ENTRIES })
    openCalendar()
    await screen.findByRole('region', { name: 'Week of 23 – 29 Nov' })
    const user = userEvent.setup()
    await within(day('MON 23 Nov')).findByRole('article', { name: 'Water, Met' })
    await user.click(within(day('MON 23 Nov')).getByRole('button', { name: 'Results of Water' }))
    const drawer = await screen.findByRole('dialog', { name: 'Water results' })
    await within(drawer).findByRole('region', { name: 'This week' })
    expect(await axe(drawer)).toHaveNoViolations()
  })

  it('has no accessibility violations with habits on the calendar and the drawer open', async () => {
    serveCalendar()
    serveHabits({ habits: [WATER], entries: ENTRIES })
    const { container } = openCalendar()
    await screen.findByRole('region', { name: 'Week of 23 – 29 Nov' })
    await within(day('MON 23 Nov')).findByRole('article', { name: 'Water, Met' })
    expect(await axe(container)).toHaveNoViolations()
    const user = userEvent.setup()
    await user.click(within(day('SAT 28 Nov')).getByRole('menuitem', { name: 'Habit' }))
    const drawer = await screen.findByRole('dialog', { name: 'Assign habit' })
    expect(await axe(drawer)).toHaveNoViolations()
  })
})
