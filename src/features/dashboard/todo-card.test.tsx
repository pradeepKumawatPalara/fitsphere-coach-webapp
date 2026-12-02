import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { axe } from 'vitest-axe'

import type { ClientListItem, DashboardTask } from '@/lib/api'
import { AISHA } from '@/test/client-fixtures'
import { createFakeAuth } from '@/test/fake-auth'
import { API, coach, mockMe, renderApp } from '@/test/render-app'
import { server } from '@/test/server'
import { addDays, dayIn, shortDate } from './alerts'
import { dueLine } from './tasks'

// "Today's to-do" (D09.3 slice S1, spec docs/specs/D09.3-dashboard-tasks-feed-touchpoints.md 5.1 and 9).
const signedIn = () => createFakeAuth({ accessToken: 'token', email: 'person@example.test' })
const today = () => dayIn(new Date(), 'Asia/Kolkata')

const KABIR: ClientListItem = { ...AISHA.client, userId: 'c-kabir', name: 'Kabir Shah', needs: [] }

const task = (over: Partial<DashboardTask> & { id: string; text: string }): DashboardTask => ({
  kind: 'manual',
  dueDate: null,
  client: null,
  formerClient: false,
  status: 'todo',
  doneAt: null,
  createdAt: '2026-12-01T05:00:00Z',
  ...over,
})

/** The tasks API in memory, as the coach API answers it. Returns what was sent, so tests can check requests. */
function serveTasks(initial: DashboardTask[] = []) {
  const tasks = [...initial]
  const sent = {
    added: [] as unknown[],
    edited: [] as unknown[],
    status: [] as unknown[],
    deleted: [] as string[],
  }
  let next = 1
  const failStatus = { on: false }
  server.use(
    http.get(`${API}/v1/coach/clients/overview`, () =>
      HttpResponse.json({
        compliance: { both: null, training: null, nutrition: null },
        touchpoints: { met: 0, of: 0 },
        needs: {},
      }),
    ),
    http.get(`${API}/v1/coach/dashboard/alerts`, () =>
      HttpResponse.json({ total: 0, all: 0, snoozed: 0, counts: {}, clients: [] }),
    ),
    http.get(`${API}/v1/coach/gym-settings`, () =>
      HttpResponse.json({ touchpointWeeklyGoal: 1, weekResetDay: 1 }),
    ),
    http.get(`${API}/v1/coach/dashboard/feed`, () => HttpResponse.json({ items: [], nextCursor: null })),
    http.get(`${API}/v1/coach/clients`, ({ request }) => {
      const q = new URL(request.url).searchParams.get('q')?.toLowerCase() ?? ''
      const hits = q && 'kabir shah'.includes(q) ? [KABIR] : []
      return HttpResponse.json({ total: hits.length, clients: hits })
    }),
    http.get(`${API}/v1/coach/dashboard/tasks`, ({ request }) => {
      const status = new URL(request.url).searchParams.get('status') ?? 'todo'
      const rows = tasks.filter((t) => t.status === status)
      const counts = {
        todo: tasks.filter((t) => t.status === 'todo').length,
        done: tasks.filter((t) => t.status === 'done').length,
      }
      return HttpResponse.json({ tasks: rows, counts, total: rows.length })
    }),
    http.post(`${API}/v1/coach/dashboard/tasks`, async ({ request }) => {
      const body = (await request.json()) as {
        text: string
        dueDate: string | null
        clientId: string | null
        done?: boolean
      }
      sent.added.push(body)
      const created = task({
        id: `t${next++}`,
        text: body.text,
        dueDate: body.dueDate,
        client: body.clientId ? { userId: body.clientId, name: 'Kabir Shah' } : null,
        status: body.done ? 'done' : 'todo',
        doneAt: body.done ? new Date().toISOString() : null,
      })
      tasks.unshift(created)
      return HttpResponse.json(created)
    }),
    http.patch(`${API}/v1/coach/dashboard/tasks/:id`, async ({ params, request }) => {
      const body = (await request.json()) as Partial<{ text: string; dueDate: string | null }>
      sent.edited.push({ id: params.id, ...body })
      const t = tasks.find((x) => x.id === params.id)
      if (!t) return HttpResponse.json({ error: { code: 'NOT_FOUND' } }, { status: 404 })
      Object.assign(t, body)
      return HttpResponse.json(t)
    }),
    http.delete(`${API}/v1/coach/dashboard/tasks/:id`, ({ params }) => {
      const i = tasks.findIndex((x) => x.id === params.id)
      const [gone] = tasks.splice(i, 1)
      sent.deleted.push(String(params.id))
      return HttpResponse.json(gone)
    }),
    http.post(`${API}/v1/coach/dashboard/tasks/status`, async ({ request }) => {
      const body = (await request.json()) as { ids: string[]; done: boolean }
      sent.status.push(body)
      if (failStatus.on) return HttpResponse.json({ error: { code: 'NOT_FOUND' } }, { status: 404 })
      for (const t of tasks)
        if (body.ids.includes(t.id))
          Object.assign(t, {
            status: body.done ? 'done' : 'todo',
            doneAt: body.done ? new Date().toISOString() : null,
          })
      return HttpResponse.json({ updated: body.ids.length })
    }),
  )
  return { sent, failStatus }
}

const card = () => screen.getByRole('region', { name: "Today's to-do" })
async function openDashboard() {
  mockMe(coach)
  renderApp('/dashboard', signedIn())
  return screen.findByRole('region', { name: "Today's to-do" })
}

describe('due lines', () => {
  it('says overdue, today, tomorrow or the day, from the gym day', () => {
    const d = '2026-12-02'
    expect(dueLine(null, d)).toBeNull()
    expect(dueLine('2026-11-30', d)).toBe(`Overdue · ${shortDate('2026-11-30')}`)
    expect(dueLine(d, d)).toBe('Due today')
    expect(dueLine('2026-12-03', d)).toBe('Due tomorrow')
    expect(dueLine('2026-12-04', d)).toBe(`Due ${shortDate('2026-12-04')}`)
  })
})

describe("Today's to-do", () => {
  it('adds a task with a due date and a client found by name (AC-DSH-01)', async () => {
    const { sent } = serveTasks()
    const user = userEvent.setup()
    await openDashboard()
    expect(await within(card()).findByText('No tasks yet')).toBeInTheDocument()

    await user.click(within(card()).getByRole('button', { name: 'Add task' }))
    const dialog = await screen.findByRole('dialog', { name: 'Add task' })
    expect(within(dialog).getByLabelText('Due date')).toHaveValue(today())
    await user.type(within(dialog).getByLabelText('Task'), "Swap Kabir's Mon–Wed sessions")
    await user.type(within(dialog).getByLabelText('Client (optional)'), 'Kab')
    await user.click(await within(dialog).findByRole('button', { name: 'Kabir Shah' }))
    expect(
      within(dialog).getByRole('button', { name: 'Remove Kabir Shah from the task' }),
    ).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Add task' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(sent.added).toEqual([
      { text: "Swap Kabir's Mon–Wed sessions", dueDate: today(), clientId: 'c-kabir' },
    ])
    const list = await within(card()).findByRole('list', { name: 'Tasks to do' })
    expect(within(list).getByText("Swap Kabir's Mon–Wed sessions")).toBeInTheDocument()
    expect(within(list).getByText('Kabir Shah')).toBeInTheDocument()
    expect(within(list).getByText('Due today')).toBeInTheDocument()
    expect(within(card()).getByRole('button', { name: 'To do 1' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('asks for the task text and sends nothing without it (AC-DSH-02)', async () => {
    const { sent } = serveTasks()
    const user = userEvent.setup()
    await openDashboard()
    await user.click(within(card()).getByRole('button', { name: 'Add task' }))
    const dialog = await screen.findByRole('dialog', { name: 'Add task' })
    await user.type(within(dialog).getByLabelText('Task'), '   ')
    await user.click(within(dialog).getByRole('button', { name: 'Add task' }))
    expect(await within(dialog).findByText('Write the task.')).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Task')).toHaveAttribute('aria-invalid', 'true')
    expect(sent.added).toEqual([])
  })

  it('selects tasks by ticking, then moves them to Done with Mark as done, and back (AC-DSH-04)', async () => {
    const { sent } = serveTasks([
      task({ id: 'a', text: 'Call Kabir' }),
      task({ id: 'b', text: 'Plan Meera' }),
      task({ id: 'c', text: 'Order bands' }),
    ])
    const user = userEvent.setup()
    await openDashboard()
    await within(card()).findByText('Call Kabir')

    await user.click(within(card()).getByRole('checkbox', { name: 'Select Call Kabir' }))
    await user.click(within(card()).getByRole('checkbox', { name: 'Select Plan Meera' }))
    // ticking only selects: nothing has moved yet
    expect(sent.status).toEqual([])
    const bar = within(card()).getByRole('region', { name: 'Selected tasks' })
    expect(within(bar).getByText('2 selected')).toBeInTheDocument()

    await user.click(within(bar).getByRole('button', { name: 'Mark as done' }))
    await waitFor(() => expect(within(card()).queryByText('Call Kabir')).not.toBeInTheDocument())
    expect(sent.status).toEqual([{ ids: ['a', 'b'], done: true }])
    expect(within(card()).getByText('Order bands')).toBeInTheDocument()
    expect(within(card()).queryByRole('region', { name: 'Selected tasks' })).not.toBeInTheDocument()

    await user.click(within(card()).getByRole('button', { name: 'Done 2' }))
    const done = await within(card()).findByRole('list', { name: 'Tasks done' })
    expect(within(done).getByText('Call Kabir')).toBeInTheDocument()
    await user.click(within(done).getByRole('checkbox', { name: 'Select Call Kabir' }))
    await user.click(within(card()).getByRole('button', { name: 'Move back to To do' }))
    await waitFor(() =>
      expect(sent.status).toEqual([
        { ids: ['a', 'b'], done: true },
        { ids: ['a'], done: false },
      ]),
    )
    expect(await within(card()).findByRole('button', { name: 'To do 2' })).toBeInTheDocument()
  })

  it('moves nothing and says so when the API refuses (AC-DSH-04)', async () => {
    const { failStatus } = serveTasks([task({ id: 'a', text: 'Call Kabir' })])
    failStatus.on = true
    const user = userEvent.setup()
    await openDashboard()
    await user.click(await within(card()).findByRole('checkbox', { name: 'Select Call Kabir' }))
    await user.click(within(card()).getByRole('button', { name: 'Mark as done' }))
    expect(await screen.findByText('We could not move these tasks. Try again.')).toBeInTheDocument()
    expect(within(card()).getByText('Call Kabir')).toBeInTheDocument()
    expect(within(card()).getByText('1 selected')).toBeInTheDocument()
  })

  it('edits a task from its menu (AC-DSH-04a)', async () => {
    const { sent } = serveTasks([task({ id: 'a', text: 'Call Kabir', dueDate: addDays(today(), 1) })])
    const user = userEvent.setup()
    await openDashboard()
    await user.click(await within(card()).findByRole('button', { name: 'More for task: Call Kabir' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Edit' }))
    const dialog = await screen.findByRole('dialog', { name: 'Edit task' })
    expect(within(dialog).getByLabelText('Task')).toHaveValue('Call Kabir')
    expect(within(dialog).getByLabelText('Due date')).toHaveValue(addDays(today(), 1))
    await user.clear(within(dialog).getByLabelText('Task'))
    await user.type(within(dialog).getByLabelText('Task'), 'Call Kabir about his knee')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(await within(card()).findByText('Call Kabir about his knee')).toBeInTheDocument()
    expect(sent.edited).toEqual([
      { id: 'a', text: 'Call Kabir about his knee', dueDate: addDays(today(), 1), clientId: null },
    ])
  })

  it('deletes a task, and Undo brings it back (AC-DSH-04b)', async () => {
    const { sent } = serveTasks([task({ id: 'a', text: 'Call Kabir', dueDate: '2026-12-09' })])
    const user = userEvent.setup()
    await openDashboard()
    await user.click(await within(card()).findByRole('button', { name: 'More for task: Call Kabir' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Delete' }))
    await waitFor(() => expect(within(card()).queryByText('Call Kabir')).not.toBeInTheDocument())
    expect(sent.deleted).toEqual(['a'])

    expect(await screen.findByText('Task deleted')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    expect(await within(card()).findByText('Call Kabir')).toBeInTheDocument()
    expect(sent.added).toEqual([{ text: 'Call Kabir', dueDate: '2026-12-09', clientId: null, done: false }])
  })

  it('shows a former client without a name, and an overdue due line in words', async () => {
    serveTasks([task({ id: 'a', text: 'Follow up', formerClient: true, dueDate: addDays(today(), -2) })])
    await openDashboard()
    const row = (await within(card()).findByText('Follow up')).closest('li')
    expect(row).not.toBeNull()
    if (!row) return
    expect(within(row).getByText('Former client')).toBeInTheDocument()
    expect(within(row).getByText(`Overdue · ${shortDate(addDays(today(), -2))}`)).toBeInTheDocument()
  })

  it('shows "Program ending soon" as an automatic task: pill, calendar link, no Edit or Delete, and Mark as done (AC-DSH-08, 12)', async () => {
    const key = 'program_ending:3f6c2a10-0000-4000-8000-000000000001'
    const text = 'Meera\'s program "Fat loss foundations" ends in 3 days: assign the next one'
    const { sent } = serveTasks([
      task({ id: key, kind: 'program_ending', text, dueDate: addDays(today(), 3), client: { userId: 'c-meera', name: 'Meera Iyer' } }),
      task({ id: 'a', text: 'Call Kabir' }),
    ])
    const user = userEvent.setup()
    await openDashboard()
    const row = (await within(card()).findByText(text)).closest('li')
    expect(row).not.toBeNull()
    if (!row) return
    expect(within(row).getByText('Automatic')).toBeInTheDocument()
    expect(within(row).getByRole('link', { name: "Open Meera Iyer's calendar" })).toHaveAttribute('href', '/clients/c-meera/calendar')
    expect(within(row).queryByRole('button', { name: /More for task/ })).not.toBeInTheDocument()
    // the manual task keeps its menu
    expect(within(card()).getByRole('button', { name: 'More for task: Call Kabir' })).toBeInTheDocument()

    await user.click(within(row).getByRole('checkbox', { name: `Select ${text}` }))
    await user.click(within(card()).getByRole('button', { name: 'Mark as done' }))
    await waitFor(() => expect(within(card()).queryByText(text)).not.toBeInTheDocument())
    expect(sent.status).toEqual([{ ids: [key], done: true }])
  })

  it('offers Retry when the tasks cannot be loaded (AC-DSH-25)', async () => {
    serveTasks()
    let fail = true
    server.use(
      http.get(`${API}/v1/coach/dashboard/tasks`, () =>
        fail
          ? new HttpResponse(null, { status: 500 })
          : HttpResponse.json({ tasks: [], counts: { todo: 0, done: 0 }, total: 0 }),
      ),
    )
    const user = userEvent.setup()
    await openDashboard()
    expect(
      await within(card()).findByText('We could not load your tasks', {}, { timeout: 5000 }),
    ).toBeInTheDocument()
    fail = false
    await user.click(within(card()).getByRole('button', { name: 'Retry' }))
    expect(await within(card()).findByText('No tasks yet')).toBeInTheDocument()
  })

  it('has no accessibility violations with tasks selected and with the dialog open (AC-DSH-26)', async () => {
    serveTasks([
      task({
        id: 'a',
        text: 'Call Kabir',
        client: { userId: 'c-kabir', name: 'Kabir Shah' },
        dueDate: today(),
      }),
    ])
    const user = userEvent.setup()
    await openDashboard()
    await user.click(await within(card()).findByRole('checkbox', { name: 'Select Call Kabir' }))
    expect(await axe(card())).toHaveNoViolations()
    await user.click(within(card()).getByRole('button', { name: 'Add task' }))
    expect(await axe(await screen.findByRole('dialog', { name: 'Add task' }))).toHaveNoViolations()
  })
})
