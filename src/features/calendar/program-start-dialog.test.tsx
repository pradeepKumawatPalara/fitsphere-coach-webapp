import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { axe } from 'vitest-axe'

import { createFakeAuth } from '@/test/fake-auth'
import { CLIENT_ID, serveClient } from '@/test/client-fixtures'
import { OVERVIEW_URL, serveCalendarApi } from '@/test/calendar-fixtures'
import { API, headCoach, mockMe, renderApp } from '@/test/render-app'
import { server } from '@/test/server'
import type { ProgramCard, ProgramListPage } from '@/lib/api'

// D06.3 "Program" in a day's add menu (boards 02d and 02b · G): pick a program and it starts on that day for this
// client, through the Programs assign API (D09.1).

const program = (over: Partial<ProgramCard> & { id: string; name: string }): ProgramCard => ({
  description: null,
  type: 'standard',
  level: 'all',
  owner: { userId: 'u-head', name: 'Test Head Coach', initials: 'TH' },
  weeks: 6,
  daysPerWeek: null,
  activeClients: 0,
  clientInitials: [],
  canEdit: true,
  archived: false,
  createdAt: '2026-11-01T00:00:00.000Z',
  ...over,
})
const FAT_LOSS = program({ id: 'p1', name: 'Fat loss foundations' })
const HOTEL = program({ id: 'p2', name: 'Hotel gym week', weeks: 1 })
const WOD = program({ id: 'p3', name: 'Iron Gym WOD', type: 'live', weeks: null })

function servePrograms(programs: ProgramCard[] = [FAT_LOSS, HOTEL, WOD]) {
  server.use(
    http.get(`${API}/v1/coach/programs`, ({ request }) => {
      const q = new URL(request.url).searchParams.get('q')?.toLowerCase() ?? ''
      const rows = programs.filter((p) => p.name.toLowerCase().includes(q))
      const page: ProgramListPage = {
        programs: rows,
        total: rows.length,
        counts: { all: rows.length, standard: 0, live: 0 },
      }
      return HttpResponse.json(page)
    }),
  )
}

/** Answers the assign call and keeps each body it was given. */
function serveAssign(status = 200, code = 'INTERNAL') {
  const bodies: Array<{ id: string; body: unknown }> = []
  server.use(
    http.post(`${API}/v1/coach/programs/:id/assign`, async ({ params, request }) => {
      bodies.push({ id: String(params.id), body: await request.json() })
      return status === 200
        ? HttpResponse.json({ assigned: 1 })
        : HttpResponse.json({ error: { code, message: 'x' } }, { status })
    }),
  )
  return bodies
}

let calendarReads = 0
function serveCalendar() {
  calendarReads = 0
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
  server.events.on('request:start', ({ request }) => {
    if (request.url.startsWith(OVERVIEW_URL)) calendarReads++
  })
}

async function openProgram() {
  mockMe(headCoach)
  serveClient()
  serveCalendar()
  renderApp(`/clients/${CLIENT_ID}/calendar`, createFakeAuth({ accessToken: 'token', email: 'head@example.test' }))
  await screen.findByRole('region', { name: 'Week of 23 – 29 Nov' })
  const user = userEvent.setup()
  await user.click(within(screen.getByRole('group', { name: 'SUN 29 Nov' })).getByRole('menuitem', { name: 'Program' }))
  const dialog = await screen.findByRole('dialog', { name: 'Assign program' })
  return { user, dialog }
}

describe('Program in the add menu of a day', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-27T05:00:00Z'))
  })
  afterEach(() => {
    vi.useRealTimers()
    server.events.removeAllListeners()
  })

  it('is on, and opens "Assign program" starting on that day, listing the programs', async () => {
    servePrograms()
    const { dialog } = await openProgram()
    expect(within(dialog).getByText(/^Starts Sun 29 Nov on/)).toBeInTheDocument()
    expect(await within(dialog).findByRole('radio', { name: /Fat loss foundations/ })).toBeInTheDocument()
    expect(within(dialog).getByText('6 weeks · Standard')).toBeInTheDocument()
    expect(within(dialog).getByText('1 week · Standard')).toBeInTheDocument()
    expect(within(dialog).getByText('Ongoing · Live')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Assign' })).toBeDisabled()
  })

  it('assigns the picked standard program to this client from Day 1 on that day, then reloads the calendar', async () => {
    servePrograms()
    const bodies = serveAssign()
    const { user, dialog } = await openProgram()
    const before = calendarReads
    await user.click(await within(dialog).findByRole('radio', { name: /Fat loss foundations/ }))
    await user.click(within(dialog).getByRole('button', { name: 'Assign' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Assign program' })).not.toBeInTheDocument())
    expect(bodies).toEqual([
      { id: 'p1', body: { clientIds: [CLIENT_ID], startDate: '2026-11-29', startFromDay: 1, onConflict: 'replace' } },
    ])
    expect(await screen.findByText('Fat loss foundations starts Sun 29 Nov')).toBeInTheDocument()
    await waitFor(() => expect(calendarReads).toBeGreaterThan(before))
  })

  it('sends a live program without a start day, and "Keep both" when chosen', async () => {
    servePrograms()
    const bodies = serveAssign()
    const { user, dialog } = await openProgram()
    await user.click(await within(dialog).findByRole('radio', { name: /Iron Gym WOD/ }))
    await user.click(within(dialog).getByRole('radio', { name: 'Keep both' }))
    await user.click(within(dialog).getByRole('button', { name: 'Assign' }))
    await waitFor(() => expect(bodies).toHaveLength(1))
    expect(bodies[0]).toEqual({
      id: 'p3',
      body: { clientIds: [CLIENT_ID], startDate: '2026-11-29', onConflict: 'keep' },
    })
  })

  it('searches the programs', async () => {
    servePrograms()
    const { user, dialog } = await openProgram()
    await within(dialog).findByRole('radio', { name: /Fat loss foundations/ })
    await user.type(within(dialog).getByRole('textbox', { name: 'Program' }), 'hotel')
    await waitFor(() =>
      expect(within(dialog).queryByRole('radio', { name: /Fat loss foundations/ })).not.toBeInTheDocument(),
    )
    expect(within(dialog).getByRole('radio', { name: /Hotel gym week/ })).toBeInTheDocument()
  })

  it('says why when the assign fails and stays open', async () => {
    servePrograms()
    serveAssign(409, 'PROGRAM_ARCHIVED')
    const { user, dialog } = await openProgram()
    await user.click(await within(dialog).findByRole('radio', { name: /Hotel gym week/ }))
    await user.click(within(dialog).getByRole('button', { name: 'Assign' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('This program is archived. Restore it first.')
    expect(screen.getByRole('dialog', { name: 'Assign program' })).toBeInTheDocument()
  })

  it('says so when there are no programs, and has no accessibility violations', async () => {
    servePrograms([])
    const { dialog } = await openProgram()
    expect(await within(dialog).findByText('No programs yet. Build one on the Programs page.')).toBeInTheDocument()
    expect(await axe(dialog)).toHaveNoViolations()
  })
})
