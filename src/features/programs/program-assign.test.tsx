import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { axe } from 'vitest-axe'

import type { Me, ProgramAssignableClient, ProgramClient, ProgramDetail } from '@/lib/api'
import { createFakeAuth } from '@/test/fake-auth'
import { API, coach, headCoach, mockMe, renderApp } from '@/test/render-app'
import { server } from '@/test/server'

// Assign program, Clients on this program, and Publish changes (Programs slice P4, spec section 7):
// AC-ASG-06, 08, 10, 13, 15 and 16 in the browser, against MSW.

const program = (over: Partial<ProgramDetail> = {}): ProgramDetail => ({
  id: 'p1',
  name: 'Hypertrophy Block A',
  description: null,
  type: 'standard',
  level: 'intermediate',
  owner: { userId: 'u1', name: 'Rahul Mehra', initials: 'RM' },
  weeks: 2,
  daysPerWeek: null,
  activeClients: 2,
  clientInitials: [],
  canEdit: true,
  archived: false,
  createdAt: '2026-12-01T00:00:00.000Z',
  settings: {
    clientsCanComment: true,
    clientsCanMessageCoach: true,
    clientsCanUploadVideos: false,
    showPastDays: null,
    showUpcomingDays: null,
  },
  weekList: [
    { weekNo: 1, name: 'Build' },
    { weekNo: 2, name: null },
  ],
  syncToClients: true,
  pendingClients: 0,
  ...over,
})

const ASSIGNABLE: ProgramAssignableClient[] = [
  { userId: 'c1', name: 'Anjali Ghosh', coachUserId: 'u2', currentProgram: null, plannedAfter: 0 },
  { userId: 'c2', name: 'Nikhil Jain', coachUserId: 'u2', currentProgram: null, plannedAfter: 3 },
  { userId: 'c3', name: 'Varun Bose', coachUserId: 'u3', currentProgram: 'Fat loss', plannedAfter: 0 },
]
const ON: ProgramClient[] = [
  {
    trainingId: 't1',
    userId: 'c9',
    name: 'Rohan Sharma',
    startDate: '2026-11-02',
    week: 2,
    ofWeeks: 2,
    progress: 45,
  },
  {
    trainingId: 't2',
    userId: 'c8',
    name: 'Isha Sen',
    startDate: '2026-11-09',
    week: 1,
    ofWeeks: 2,
    progress: 33,
  },
]

type Sent = Array<{ method: string; path: string; body: unknown }>

function serve(p: ProgramDetail) {
  const sent: Sent = []
  let current = p
  server.use(
    http.get(`${API}/v1/coach/programs/p1`, () => HttpResponse.json({ program: current })),
    http.get(`${API}/v1/coach/programs/p1/days`, () => HttpResponse.json({ items: [] })),
    http.get(`${API}/v1/coach/programs/p1/assignable`, ({ request }) => {
      const q = (new URL(request.url).searchParams.get('q') ?? '').toLowerCase()
      return HttpResponse.json({
        clients: ASSIGNABLE.filter((c) => (c.name ?? '').toLowerCase().includes(q)),
      })
    }),
    http.get(`${API}/v1/coach/programs/p1/clients`, () => HttpResponse.json({ clients: ON })),
    http.get(`${API}/v1/coach/coaches`, () =>
      HttpResponse.json({
        coaches: [
          {
            id: 'm2',
            userId: 'u2',
            role: 'coach',
            status: 'active',
            displayName: 'Neha Kapoor',
            email: 'n@example.test',
            clientCount: 2,
          },
        ],
      }),
    ),
    http.post(`${API}/v1/coach/programs/p1/assign`, async ({ request }) => {
      const body = (await request.json()) as { clientIds: string[] }
      sent.push({ method: 'POST', path: 'assign', body })
      return HttpResponse.json({ batch: 'b1', assigned: body.clientIds.length }, { status: 201 })
    }),
    http.post(`${API}/v1/coach/programs/p1/clients/:id/remove`, ({ params }) => {
      sent.push({ method: 'POST', path: `remove/${String(params.id)}`, body: null })
      return new HttpResponse(null, { status: 204 })
    }),
    http.post(`${API}/v1/coach/programs/p1/publish-changes`, () => {
      sent.push({ method: 'POST', path: 'publish-changes', body: null })
      current = { ...current, pendingClients: 0 }
      return HttpResponse.json({ clients: 2, updated: 2 })
    }),
    http.patch(`${API}/v1/coach/programs/p1`, async ({ request }) => {
      const body = (await request.json()) as { syncToClients?: boolean }
      sent.push({ method: 'PATCH', path: 'program', body })
      current = { ...current, syncToClients: body.syncToClients ?? current.syncToClients }
      return HttpResponse.json({ program: current })
    }),
  )
  return sent
}

async function open(p = program(), role: Me = headCoach) {
  mockMe(role)
  const sent = serve(p)
  const user = userEvent.setup()
  const view = renderApp('/programs/p1', createFakeAuth({ accessToken: 'token', email: 'x@example.test' }))
  await screen.findByRole('heading', { name: p.name })
  return { sent, user, ...view }
}

describe('Assign program', () => {
  it('assigns the chosen clients from a start day, with Replace by default when they have workouts; axe passes', async () => {
    const { sent, user } = await open()
    await user.click(screen.getByRole('button', { name: 'Assign program' }))
    const dialog = await screen.findByRole('dialog', { name: 'Assign Hypertrophy Block A' })
    await within(dialog).findByText('Anjali Ghosh')
    expect(within(dialog).getByText('On Fat loss')).toBeInTheDocument()
    await user.clear(within(dialog).getByLabelText('Start date'))
    await user.type(within(dialog).getByLabelText('Start date'), '2026-12-07')
    await user.selectOptions(within(dialog).getByRole('combobox', { name: 'Start from week' }), '2')
    await user.click(within(dialog).getByRole('checkbox', { name: /Anjali Ghosh/ }))
    await user.click(within(dialog).getByRole('checkbox', { name: /Nikhil Jain/ }))
    expect(within(dialog).getByText('Selected · 2')).toBeInTheDocument()
    expect(within(dialog).getByText(/Nikhil Jain has workouts after/)).toBeInTheDocument()
    expect(within(dialog).getByRole('radio', { name: /Replace them/ })).toBeChecked()
    expect(await axe(dialog)).toHaveNoViolations()
    await user.click(within(dialog).getByRole('button', { name: 'Assign to 2 clients' }))
    await waitFor(() =>
      expect(sent).toContainEqual({
        method: 'POST',
        path: 'assign',
        body: { clientIds: ['c1', 'c2'], startDate: '2026-12-07', startFromDay: 8, onConflict: 'replace' },
      }),
    )
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Assign Hypertrophy Block A' })).not.toBeInTheDocument(),
    )
  })

  it('Keep both is sent when chosen; a removed selection is not sent', async () => {
    const { sent, user } = await open()
    await user.click(screen.getByRole('button', { name: 'Assign program' }))
    const dialog = await screen.findByRole('dialog', { name: 'Assign Hypertrophy Block A' })
    await user.click(await within(dialog).findByRole('checkbox', { name: /Nikhil Jain/ }))
    await user.click(within(dialog).getByRole('checkbox', { name: /Anjali Ghosh/ }))
    await user.click(within(dialog).getByRole('button', { name: 'Remove Anjali Ghosh from the selection' }))
    await user.click(within(dialog).getByRole('radio', { name: 'Keep both' }))
    await user.click(within(dialog).getByRole('button', { name: 'Assign to 1 client' }))
    await waitFor(() => expect(sent.at(-1)?.body).toMatchObject({ clientIds: ['c2'], onConflict: 'keep' }))
  })

  it('keeps the list and the selection in their own panels, and Clear all empties the selection', async () => {
    const { user } = await open()
    await user.click(screen.getByRole('button', { name: 'Assign program' }))
    const dialog = await screen.findByRole('dialog', { name: 'Assign Hypertrophy Block A' })
    const clients = within(dialog).getByRole('region', { name: 'Clients' })
    const chosen = within(dialog).getByRole('region', { name: 'Selected clients' })
    await user.click(await within(clients).findByRole('checkbox', { name: /Anjali Ghosh/ }))
    // the note sits under the name in the clients panel, never in the Selected panel
    expect(within(clients).getByText('On Fat loss')).toBeInTheDocument()
    expect(within(chosen).queryByText('On Fat loss')).not.toBeInTheDocument()
    expect(within(chosen).getByText('Anjali Ghosh')).toBeInTheDocument()
    await user.click(within(chosen).getByRole('button', { name: 'Clear all' }))
    expect(within(dialog).getByText('Selected · 0')).toBeInTheDocument()
    expect(within(chosen).getByText('Tick the clients to give this program to.')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Assign to 0 clients' })).toBeDisabled()
  })

  it('AC-ASG-06: a coach has no coach filter', async () => {
    const { user } = await open(program(), coach)
    await user.click(screen.getByRole('button', { name: 'Assign program' }))
    const dialog = await screen.findByRole('dialog', { name: 'Assign Hypertrophy Block A' })
    expect(within(dialog).queryByRole('combobox', { name: 'Coach' })).not.toBeInTheDocument()
  })

  it('Assign and Clients are on every program, also one the coach can only view (owner, 2 Dec 2026)', async () => {
    await open(program({ canEdit: false }), coach)
    expect(screen.getByRole('button', { name: 'Assign program' })).toBeEnabled()
    expect(screen.getByRole('button', { name: /^Clients/ })).toBeEnabled()
    expect(screen.queryByRole('button', { name: /Duplicate|Use a copy/ })).not.toBeInTheDocument()
  })
  it('an archived program cannot be assigned', async () => {
    await open(program({ archived: true }))
    expect(screen.getByRole('button', { name: 'Assign program' })).toBeDisabled()
  })
})

describe('Clients on this program', () => {
  it('AC-ASG-08 and 15: lists clients with week and progress, and removes after a confirmation', async () => {
    const { sent, user } = await open()
    await user.click(screen.getByRole('button', { name: 'Clients · 2' }))
    const dialog = await screen.findByRole('dialog', { name: 'Clients on this program · 2' })
    expect(within(dialog).getByText(/week 2 of 2/)).toBeInTheDocument()
    expect(within(dialog).getByText('45%')).toHaveTextContent('45% through')
    expect(await axe(dialog)).toHaveNoViolations()
    await user.click(within(dialog).getByRole('button', { name: 'Remove Rohan Sharma' }))
    expect(sent.some((s) => s.path.startsWith('remove'))).toBe(false)
    await user.click(within(dialog).getByRole('button', { name: 'Remove Rohan Sharma?' }))
    await waitFor(() => expect(sent).toContainEqual({ method: 'POST', path: 'remove/t1', body: null }))
  })
})

describe('Send my changes to assigned clients', () => {
  it('AC-ASG-10: shows how many clients have not been sent the changes, and Publish changes sends them', async () => {
    const { sent, user } = await open(program({ pendingClients: 2 }))
    expect(screen.getByText('Changes not sent to 2 clients')).toHaveAttribute('role', 'status')
    await user.click(screen.getByRole('button', { name: 'Publish changes' }))
    await waitFor(() => expect(sent).toContainEqual({ method: 'POST', path: 'publish-changes', body: null }))
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Publish changes' })).not.toBeInTheDocument(),
    )
  })

  it('AC-ASG-13: turning the switch off is saved and hides Publish changes', async () => {
    const { sent, user } = await open(program({ pendingClients: 2 }))
    await user.click(screen.getByRole('switch', { name: 'Send my changes to assigned clients' }))
    await waitFor(() =>
      expect(sent).toContainEqual({ method: 'PATCH', path: 'program', body: { syncToClients: false } }),
    )
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Publish changes' })).not.toBeInTheDocument(),
    )
    expect(screen.getByText(/Off: clients keep the workouts they were given/)).toBeInTheDocument()
  })

  it('is not shown to someone who cannot edit the program', async () => {
    await open(program({ canEdit: false, pendingClients: 2 }))
    expect(
      screen.queryByRole('switch', { name: 'Send my changes to assigned clients' }),
    ).not.toBeInTheDocument()
  })
})
