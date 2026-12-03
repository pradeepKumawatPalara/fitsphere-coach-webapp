import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { axe } from 'vitest-axe'

import { createFakeAuth } from '@/test/fake-auth'
import { CLIENT_ID, serveClient } from '@/test/client-fixtures'
import { PLANS_URL, plan, serveCalendarApi, servePlans } from '@/test/calendar-fixtures'
import { headCoach, mockMe, renderApp } from '@/test/render-app'
import { server } from '@/test/server'
import type { Plan } from '@/lib/api'

// D08.1 (CW-D-47): plans on the client calendar, as drawn on board "02a · Client calendar | 2": "Add plan" in the
// sidebar's ACTIONS opens the client's plans (board 02e) when they have any, else the Add plan form (board 02f)
// (Dashboard owner, 3 Dec 2026); the week's plan pill opens that plan, and a plan shows as the orange line, the
// "Plan · week N" tag and the coach-only note as a tag next to the date. There is no Plans button and no band on the
// calendar.

const CURRENT = plan({ id: 'p1' }) // 23 Nov to 20 Dec 2026, today (27 Nov) is its day 5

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

function openCalendar(search = '') {
  mockMe(headCoach)
  serveClient()
  return renderApp(
    `/clients/${CLIENT_ID}/calendar${search}`,
    createFakeAuth({ accessToken: 'token', email: 'head@example.test' }),
  )
}

const day = (name: string) => screen.getByRole('group', { name })

/** Serves the plans from a list that the tests change, and keeps each write that reaches the API. */
function servePlansApi(initial: Plan[]) {
  let plans = initial
  const writes: Array<{ method: string; url: string; body: unknown }> = []
  server.use(
    http.get(PLANS_URL, () => HttpResponse.json({ today: '2026-11-27', timeZone: 'Asia/Kolkata', plans })),
    http.post(PLANS_URL, async ({ request }) => {
      const body = (await request.json()) as Partial<Plan> & {
        lengthValue: number
        lengthUnit: 'days' | 'weeks'
      }
      writes.push({ method: 'POST', url: request.url, body })
      const days = body.lengthUnit === 'weeks' ? body.lengthValue * 7 : body.lengthValue
      const created = plan({
        id: 'new',
        startDate: String(body.startDate),
        endDate: new Date(Date.parse(`${body.startDate}T00:00:00Z`) + (days - 1) * 86_400_000)
          .toISOString()
          .slice(0, 10),
        lengthValue: body.lengthValue,
        lengthUnit: body.lengthUnit,
        days,
        priorities: body.priorities ?? [],
        dailyNotes: body.dailyNotes ?? {},
        status: 'upcoming',
      })
      plans = [created, ...plans]
      return HttpResponse.json({ plan: created }, { status: 201 })
    }),
    http.patch(`${PLANS_URL}/:id`, async ({ params, request }) => {
      const body = (await request.json()) as Partial<Plan>
      writes.push({ method: 'PATCH', url: request.url, body })
      plans = plans.map((p) => (p.id === params.id ? { ...p, ...body } : p))
      return HttpResponse.json({ plan: plans.find((p) => p.id === params.id) })
    }),
    http.delete(`${PLANS_URL}/:id`, ({ params, request }) => {
      writes.push({ method: 'DELETE', url: request.url, body: null })
      plans = plans.filter((p) => p.id !== params.id)
      return new HttpResponse(null, { status: 204 })
    }),
  )
  return writes
}

/** The link under ACTIONS in the sidebar. */
async function clickSidebarAddPlan(user: ReturnType<typeof userEvent.setup>) {
  await screen.findByRole('region', { name: 'Week of 23 – 29 Nov' })
  await user.click(
    within(screen.getByRole('navigation', { name: 'Actions' })).getByRole('link', { name: 'Add plan' }),
  )
}

/**
 * Opens Add plan the way a coach does: the link under ACTIONS in the sidebar, which opens the form straight away for a
 * client without plans, or the list of plans (board 02e) with its own Add plan button.
 */
async function openAddPlan() {
  const user = userEvent.setup()
  await clickSidebarAddPlan(user)
  const opened = await screen.findByRole('dialog', { name: /^(Plans|Add plan)$/ })
  if (within(opened).queryByRole('heading', { name: 'Plans' })) {
    await user.click(within(opened).getByRole('button', { name: 'Add plan' }))
  }
  const form = await screen.findByRole('dialog', { name: 'Add plan' })
  return { user, form }
}

describe('plans on the client calendar', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-27T05:00:00Z'))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('has Add plan under ACTIONS in the sidebar on a client page, and the calendar has no Plans button or band', async () => {
    serveCalendar()
    servePlans([CURRENT])
    openCalendar()
    await screen.findByRole('region', { name: 'Week of 23 – 29 Nov' })
    expect(
      within(screen.getByRole('navigation', { name: 'Actions' })).getByRole('link', { name: 'Add plan' }),
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Plans' })).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Current plan' })).not.toBeInTheDocument()
    expect(screen.queryByText('No plan covers this week yet.')).not.toBeInTheDocument()
  })

  it('does not show ACTIONS away from a client', async () => {
    mockMe(headCoach)
    renderApp('/dashboard', createFakeAuth({ accessToken: 'token', email: 'head@example.test' }))
    await screen.findByRole('link', { name: /Dashboard/ })
    expect(screen.queryByRole('navigation', { name: 'Actions' })).not.toBeInTheDocument()
  })

  it('draws the plan tag on its weeks, and each plan day carries its weekday note as a tag by the date', async () => {
    serveCalendar()
    servePlans([CURRENT])
    openCalendar()
    const week = await screen.findByRole('region', { name: 'Week of 23 – 29 Nov' })
    expect(await within(week).findByRole('button', { name: /Plan · week 1/ })).toBeInTheDocument()
    // Monday and Friday have a note; the other days of the plan have none
    const monday = await within(day('MON 23 Nov')).findByRole('button', {
      name: 'Plan note, coach only: Tempo squats 3-1-1',
    })
    expect(
      within(day('FRI 27 Nov')).getByRole('button', { name: /Plan note, coach only: Walk 8,000 steps/ }),
    ).toBeInTheDocument()
    expect(within(day('TUE 24 Nov')).queryByRole('button', { name: /Plan note/ })).not.toBeInTheDocument()
    // the tag is in the day's header, not a box in the day's body
    expect(within(day('MON 23 Nov')).queryByText('Plan · coach only')).not.toBeInTheDocument()
    // pressing it opens the whole note, marked coach only
    await userEvent.setup().click(monday)
    expect(await screen.findByText('Plan · coach only')).toBeInTheDocument()
    // the next week is week 2 of the plan, and its Monday repeats the Monday note
    const next = screen.getByRole('region', { name: 'Week of 30 Nov – 6 Dec' })
    expect(within(next).getByRole('button', { name: /Plan · week 2/ })).toBeInTheDocument()
    expect(
      within(day('MON 30 Nov')).getByRole('button', { name: 'Plan note, coach only: Tempo squats 3-1-1' }),
    ).toBeInTheDocument()
  })

  it('adds a plan: the end day fills in from the length, and the plan, its priorities and notes are sent', async () => {
    serveCalendar()
    const writes = servePlansApi([CURRENT])
    openCalendar()
    const { user, form } = await openAddPlan()
    const start = within(form).getByLabelText('Start date')
    await user.clear(start)
    await user.type(start, '2026-12-21')
    await user.type(within(form).getByLabelText('Length in weeks'), '2')
    expect(within(form).getByLabelText('End date')).toHaveValue('2027-01-03')
    expect(
      within(form).getByText(/2 weeks = 14 days, counting the start day. Ends Sun, 3 Jan 2027./),
    ).toBeInTheDocument()
    await user.type(within(form).getByLabelText('Plan priorities'), 'Deload, mobility ,')
    await user.type(within(form).getByLabelText('Monday'), 'Light squats')
    expect(within(form).getByText('1 of 7 days filled')).toBeInTheDocument()
    await user.click(within(form).getByRole('button', { name: 'Save plan' }))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]).toMatchObject({
      method: 'POST',
      body: {
        startDate: '2026-12-21',
        lengthValue: 2,
        lengthUnit: 'weeks',
        priorities: ['Deload', 'mobility'],
        dailyNotes: { mon: 'Light squats' },
      },
    })
    expect(await screen.findByText('Plan added')).toBeInTheDocument()
    // the drawer closes
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Add plan' })).not.toBeInTheDocument())
  })

  it('works the length out from an end day, counting days when it is not whole weeks', async () => {
    serveCalendar()
    servePlansApi([])
    openCalendar()
    const { user, form } = await openAddPlan()
    const start = within(form).getByLabelText('Start date')
    await user.clear(start)
    await user.type(start, '2026-12-01')
    const end = within(form).getByLabelText('End date')
    await user.type(end, '2026-12-28')
    expect(await within(form).findByLabelText('Length in weeks')).toHaveValue(4)
    // a date box that already holds a date takes the new one in one go (a browser's date picker does the same)
    fireEvent.change(end, { target: { value: '2026-12-30' } })
    expect(await within(form).findByLabelText('Length in days')).toHaveValue(30)
    expect(
      within(form).getByText(/isn't a whole number of weeks, so length is shown in days/),
    ).toBeInTheDocument()
  })

  it('checks the form: a start date, a length, and the dates of another plan', async () => {
    serveCalendar()
    const writes = servePlansApi([CURRENT])
    openCalendar()
    const { user, form } = await openAddPlan()
    await user.click(within(form).getByRole('button', { name: 'Save plan' }))
    expect(
      await within(form).findByText('Enter how many weeks the plan runs, from 1 to 52.'),
    ).toBeInTheDocument()
    await user.click(within(form).getByRole('button', { name: 'Days' }))
    await user.type(within(form).getByLabelText('Length in days'), '400')
    await user.click(within(form).getByRole('button', { name: 'Save plan' }))
    expect(
      await within(form).findByText('Enter how many days the plan runs, from 1 to 365.'),
    ).toBeInTheDocument()
    // today (27 Nov) is inside the current plan, so a plan that starts today overlaps it
    await user.clear(within(form).getByLabelText('Length in days'))
    await user.type(within(form).getByLabelText('Length in days'), '5')
    await user.click(within(form).getByRole('button', { name: 'Save plan' }))
    expect(
      await within(form).findByText(
        'These dates overlap another plan (from 23/11/2026). Change the start date or length.',
      ),
    ).toBeInTheDocument()
    expect(writes).toHaveLength(0)
  })

  it('shows what the API says when it refuses the dates, and stays open', async () => {
    serveCalendar()
    servePlansApi([])
    server.use(
      http.post(PLANS_URL, () =>
        HttpResponse.json(
          { error: { code: 'PLAN_OVERLAP', message: 'These dates overlap another plan.' } },
          { status: 409 },
        ),
      ),
    )
    openCalendar()
    const { user, form } = await openAddPlan()
    await user.type(within(form).getByLabelText('Length in weeks'), '2')
    await user.click(within(form).getByRole('button', { name: 'Save plan' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent(
      'These dates overlap another plan. Change the start date or length.',
    )
    expect(screen.getByRole('dialog', { name: 'Add plan' })).toBeInTheDocument()
  })

  it('opens a plan from the week pill, shows what it holds, and saves only what the form holds', async () => {
    serveCalendar()
    const writes = servePlansApi([CURRENT])
    openCalendar()
    const week = await screen.findByRole('region', { name: 'Week of 23 – 29 Nov' })
    const user = userEvent.setup()
    await user.click(await within(week).findByRole('button', { name: /Plan · week 1/ }))
    const form = await screen.findByRole('dialog', { name: 'Edit plan' })
    expect(within(form).getByLabelText('Start date')).toHaveValue('2026-11-23')
    expect(within(form).getByLabelText('End date')).toHaveValue('2026-12-20')
    expect(within(form).getByLabelText('Length in weeks')).toHaveValue(4)
    expect(within(form).getByLabelText('Plan priorities')).toHaveValue(
      'Single-arm push, Slow tempo on squats',
    )
    expect(within(form).getByLabelText('Monday')).toHaveValue('Tempo squats 3-1-1')
    expect(within(form).getByLabelText('Tuesday')).toHaveValue('')
    await user.clear(within(form).getByLabelText('Plan priorities'))
    await user.type(within(form).getByLabelText('Plan priorities'), 'Deload')
    await user.click(within(form).getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]).toMatchObject({
      method: 'PATCH',
      body: { startDate: '2026-11-23', lengthValue: 4, lengthUnit: 'weeks', priorities: ['Deload'] },
    })
    expect(await screen.findByText('Plan saved')).toBeInTheDocument()
  })

  it('opens from a link, ?plan=<id>', async () => {
    serveCalendar()
    servePlans([CURRENT])
    openCalendar('?plan=p1')
    expect(await screen.findByRole('dialog', { name: 'Edit plan' })).toBeInTheDocument()
  })

  it('shows no drawer for a ?plan= id that is no plan', async () => {
    serveCalendar()
    servePlans([CURRENT])
    openCalendar('?plan=nope')
    await screen.findByRole('region', { name: 'Week of 23 – 29 Nov' })
    expect(await screen.findByRole('button', { name: /Plan · week 1/ })).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: /plan/i })).not.toBeInTheDocument()
  })

  it('deletes a plan from its form after asking, and says what it takes away', async () => {
    serveCalendar()
    const writes = servePlansApi([CURRENT])
    openCalendar('?plan=p1')
    const user = userEvent.setup()
    const form = await screen.findByRole('dialog', { name: 'Edit plan' })
    await user.click(within(form).getByRole('button', { name: 'Delete plan' }))
    const ask = await screen.findByRole('dialog', { name: 'Delete plan 23 Nov – 20 Dec 2026?' })
    expect(within(ask).getByText(/never see plans/)).toBeInTheDocument()
    await user.click(within(ask).getByRole('button', { name: 'Cancel' }))
    expect(writes).toHaveLength(0)
    await user.click(within(form).getByRole('button', { name: 'Delete plan' }))
    await user.click(
      within(await screen.findByRole('dialog', { name: /Delete plan 23 Nov/ })).getByRole('button', {
        name: 'Delete plan',
      }),
    )
    await waitFor(() => expect(writes.map((w) => w.method)).toEqual(['DELETE']))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Edit plan' })).not.toBeInTheDocument())
    // the plan is gone from the calendar
    await waitFor(() => expect(screen.queryByRole('button', { name: /Plan · week/ })).not.toBeInTheDocument())
  })

  it('opens the Add plan form straight away from the sidebar when the client has no plans', async () => {
    serveCalendar()
    servePlans([])
    openCalendar()
    const user = userEvent.setup()
    await clickSidebarAddPlan(user)
    const form = await screen.findByRole('dialog', { name: 'Add plan' })
    expect(within(form).getByText(/set the dates and what this stretch should focus on/)).toBeInTheDocument()
    expect(within(form).getByLabelText('Start date')).toBeInTheDocument()
    // nothing to go back to
    expect(within(form).queryByRole('button', { name: 'Back to plans' })).not.toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: 'Plans' })).not.toBeInTheDocument()
  })

  it('opens the list of plans from the sidebar when the client has plans (board 02e)', async () => {
    serveCalendar()
    const upcoming = plan({
      id: 'p2',
      startDate: '2026-12-21',
      endDate: '2027-01-03',
      lengthValue: 2,
      lengthUnit: 'weeks',
      days: 14,
      priorities: [],
      dailyNotes: {},
      status: 'upcoming',
    })
    servePlans([CURRENT, upcoming])
    openCalendar()
    const user = userEvent.setup()
    await clickSidebarAddPlan(user)
    const drawer = await screen.findByRole('dialog', { name: 'Plans' })
    expect(within(drawer).getByText(/priorities for a stretch of days/)).toBeInTheDocument()
    expect(within(drawer).getByRole('button', { name: 'Add plan' })).toBeInTheDocument()
    // the latest start first, each with its status, length, progress, priorities and daily plan
    const cards = within(within(drawer).getByRole('list', { name: 'Plans' })).getAllByRole('listitem')
    expect(cards).toHaveLength(2)
    const [first, second] = cards as [HTMLElement, HTMLElement]
    expect(within(first).getByText('21 Dec 2026 – 3 Jan 2027')).toBeInTheDocument()
    expect(within(first).getByText('Upcoming')).toBeInTheDocument()
    expect(within(first).getByText('14 days · starts 21 Dec')).toBeInTheDocument()
    expect(within(first).getByText('No priorities added')).toBeInTheDocument()
    expect(within(first).getByText('Not added')).toBeInTheDocument()
    expect(within(second).getByText('23 Nov – 20 Dec 2026')).toBeInTheDocument()
    expect(within(second).getByText('Current')).toBeInTheDocument()
    expect(within(second).getByText('28 days · day 5 of 28')).toBeInTheDocument()
    expect(within(second).getByText('Single-arm push, Slow tempo on squats')).toBeInTheDocument()
    expect(within(second).getByText(/of 7 days filled/)).toBeInTheDocument()
    // the eye opens the plan's form, and ‹ goes back to the list
    await user.click(within(second).getByRole('button', { name: 'Open plan 23 Nov – 20 Dec 2026' }))
    const form = await screen.findByRole('dialog', { name: 'Edit plan' })
    expect(within(form).getByLabelText('Start date')).toHaveValue('2026-11-23')
    await user.click(within(form).getByRole('button', { name: 'Back to plans' }))
    expect(await screen.findByRole('dialog', { name: 'Plans' })).toBeInTheDocument()
    // the list's Add plan opens the empty form, which also goes back
    await user.click(within(screen.getByRole('dialog', { name: 'Plans' })).getByRole('button', { name: 'Add plan' }))
    const add = await screen.findByRole('dialog', { name: 'Add plan' })
    expect(within(add).getByRole('button', { name: 'Back to plans' })).toBeInTheDocument()
  })

  it('deletes a plan from the list after asking, and keeps the list open with "No plans yet"', async () => {
    serveCalendar()
    const writes = servePlansApi([CURRENT])
    openCalendar()
    const user = userEvent.setup()
    await clickSidebarAddPlan(user)
    const drawer = await screen.findByRole('dialog', { name: 'Plans' })
    await user.click(within(drawer).getByRole('button', { name: 'Delete plan 23 Nov – 20 Dec 2026' }))
    const ask = await screen.findByRole('dialog', { name: 'Delete plan 23 Nov – 20 Dec 2026?' })
    await user.click(within(ask).getByRole('button', { name: 'Delete plan' }))
    await waitFor(() => expect(writes.map((w) => w.method)).toEqual(['DELETE']))
    expect(await within(screen.getByRole('dialog', { name: 'Plans' })).findByText('No plans yet')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('button', { name: /Plan · week/ })).not.toBeInTheDocument())
  })

  it('has no Delete plan in the Add plan form', async () => {
    serveCalendar()
    servePlans([CURRENT])
    openCalendar()
    const { form } = await openAddPlan()
    expect(within(form).queryByRole('button', { name: 'Delete plan' })).not.toBeInTheDocument()
  })

  it('says so with Retry when the plans cannot be loaded, and the calendar still works', async () => {
    serveCalendar()
    let fail = true
    server.use(
      http.get(PLANS_URL, () =>
        fail
          ? HttpResponse.json({ error: { code: 'INTERNAL' } }, { status: 500 })
          : HttpResponse.json({ today: '2026-11-27', timeZone: 'Asia/Kolkata', plans: [CURRENT] }),
      ),
    )
    openCalendar()
    expect(await screen.findByText('We could not load the plans.')).toBeInTheDocument()
    expect(await screen.findByRole('region', { name: 'Week of 23 – 29 Nov' })).toBeInTheDocument()
    fail = false
    await userEvent.setup().click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByRole('button', { name: /Plan · week 1/ })).toBeInTheDocument()
  })

  it('has no accessibility violations on the calendar with a plan, or on the form', async () => {
    serveCalendar()
    servePlans([CURRENT])
    const { container } = openCalendar()
    await screen.findByRole('button', { name: /Plan · week 1/ })
    expect(await axe(container)).toHaveNoViolations()
    const { form } = await openAddPlan()
    expect(await axe(form)).toHaveNoViolations()
    await userEvent.setup().click(within(form).getByRole('button', { name: 'Back to plans' }))
    expect(await axe(await screen.findByRole('dialog', { name: 'Plans' }))).toHaveNoViolations()
  })
})
