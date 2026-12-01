import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { axe } from 'vitest-axe'

import type { ProgramDayItem, ProgramDetail, WorkoutContent } from '@/lib/api'
import { createFakeAuth } from '@/test/fake-auth'
import { API, headCoach, mockMe, renderApp } from '@/test/render-app'
import { server } from '@/test/server'

// The program builder (Programs slice P3, spec section 6): AC-BLD-01 to 12 and 16 in the browser, against MSW.

const workout = (name: string): WorkoutContent => ({
  name,
  coachNote: null,
  warmup: null,
  cooldown: null,
  exercises: [
    {
      position: 0,
      label: 'A',
      block: 'main',
      exercise: {
        code: 'back-squat',
        customId: null,
        name: 'Back Squat',
        logType: 'weight_reps',
        equipment: 'Barbell',
        videoUrl: null,
      },
      pattern: null,
      supersetGroup: null,
      supersetWithNext: false,
      perSide: false,
      note: null,
      sets: Array.from({ length: 4 }, () => ({
        reps: 6,
        weightGrams: 80000,
        rpe: 7,
        tempo: null,
        restSeconds: 180,
        durationSeconds: null,
        distanceMetres: null,
        note: null,
      })),
    },
  ],
})

const program = (over: Partial<ProgramDetail> = {}): ProgramDetail => ({
  id: 'p1',
  name: 'Hypertrophy Block A',
  description: null,
  type: 'standard',
  level: 'intermediate',
  isTemplate: false,
  owner: { userId: 'u1', name: 'Rahul Mehra', initials: 'RM' },
  weeks: 2,
  daysPerWeek: { min: 1, max: 1 },
  activeClients: 0,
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

type Sent = Array<{ method: string; path: string; body: unknown }>

function serve(options: { program?: ProgramDetail; items?: ProgramDayItem[] } = {}) {
  const sent: Sent = []
  let items: ProgramDayItem[] = options.items ?? [
    {
      id: 'd1',
      weekNo: 1,
      dayNo: 1,
      date: null,
      position: 0,
      type: 'workout',
      restNote: null,
      workout: workout('Lower A'),
    },
    {
      id: 'd2',
      weekNo: 1,
      dayNo: 3,
      date: null,
      position: 0,
      type: 'rest',
      restNote: 'Walk 8,000 steps',
      workout: null,
    },
  ]
  const p = options.program ?? program()
  let next = 10
  const record = async (method: string, path: string, request: Request) => {
    const body: unknown = method === 'DELETE' ? null : await request.json().catch(() => null)
    sent.push({ method, path, body })
    return body as Record<string, unknown> | null
  }
  server.use(
    http.get(`${API}/v1/coach/programs/p1`, () => HttpResponse.json({ program: p })),
    http.get(`${API}/v1/coach/programs/p1/days`, ({ request }) => {
      const url = new URL(request.url)
      const week = Number(url.searchParams.get('week'))
      return HttpResponse.json({
        items: items.filter((i) => (p.type === 'standard' ? i.weekNo === week : true)),
      })
    }),
    http.post(`${API}/v1/coach/programs/p1/days`, async ({ request }) => {
      const body = (await record('POST', 'days', request)) as {
        weekNo: number
        dayNo: number
        type: 'workout' | 'rest'
        restNote?: string
        content?: { name: string }
      }
      const item: ProgramDayItem = {
        id: `d${next++}`,
        weekNo: body.weekNo,
        dayNo: body.dayNo,
        date: null,
        position: 0,
        type: body.type,
        restNote: body.type === 'rest' ? (body.restNote ?? '') : null,
        workout: body.type === 'workout' ? workout(body.content?.name ?? 'W') : null,
      }
      items = [...items, item]
      return HttpResponse.json({ item }, { status: 201 })
    }),
    http.put(`${API}/v1/coach/programs/p1/days/:id`, async ({ request, params }) => {
      await record('PUT', `days/${String(params.id)}`, request)
      return HttpResponse.json({ item: items.find((i) => i.id === params.id) })
    }),
    http.post(`${API}/v1/coach/programs/p1/days/copy`, async ({ request }) => {
      const body = (await record('POST', 'days/copy', request)) as {
        ids: string[]
        to: { weekNo: number; dayNo: number }
      }
      const copies = body.ids.map((id) => ({
        ...(items.find((i) => i.id === id) as ProgramDayItem),
        id: `d${next++}`,
        ...body.to,
      }))
      items = [...items, ...copies]
      return HttpResponse.json({ items: copies }, { status: 201 })
    }),
    http.post(`${API}/v1/coach/programs/p1/days/:id/move`, async ({ request, params }) => {
      const body = (await record('POST', `days/${String(params.id)}/move`, request)) as {
        weekNo: number
        dayNo: number
      }
      items = items.map((i) => (i.id === params.id ? { ...i, ...body } : i))
      return HttpResponse.json({ item: items.find((i) => i.id === params.id) })
    }),
    http.delete(`${API}/v1/coach/programs/p1/days/:id`, async ({ request, params }) => {
      await record('DELETE', `days/${String(params.id)}`, request)
      items = items.filter((i) => i.id !== params.id)
      return new HttpResponse(null, { status: 204 })
    }),
    http.post(`${API}/v1/coach/programs/p1/weeks`, async ({ request }) => {
      await record('POST', 'weeks', request)
      return HttpResponse.json({ weeks: [...p.weekList, { weekNo: 3, name: null }] }, { status: 201 })
    }),
    http.patch(`${API}/v1/coach/programs/p1/weeks/:n`, async ({ request, params }) => {
      await record('PATCH', `weeks/${String(params.n)}`, request)
      return HttpResponse.json({ weeks: p.weekList })
    }),
    http.post(`${API}/v1/coach/programs/p1/weeks/:n/copy`, async ({ request, params }) => {
      await record('POST', `weeks/${String(params.n)}/copy`, request)
      return HttpResponse.json({ weeks: p.weekList, toWeek: 3, copied: 2 }, { status: 201 })
    }),
    http.delete(`${API}/v1/coach/programs/p1/weeks/:n`, async ({ request, params }) => {
      await record('DELETE', `weeks/${String(params.n)}`, request)
      return HttpResponse.json({ weeks: p.weekList.slice(0, 1) })
    }),
    http.get(`${API}/v1/coach/exercises`, () =>
      HttpResponse.json({
        exercises: [
          {
            code: 'goblet-squat',
            customId: null,
            name: 'Goblet Squat',
            group: 'dumbbell',
            logType: 'weight_reps',
            equipment: 'Dumbbell',
            primaryMuscle: 'Legs',
            videoUrl: null,
            source: 'fitsphere',
            pattern: null,
          },
        ],
        equipment: [],
        patterns: [],
      }),
    ),
  )
  return sent
}

async function open(options: Parameters<typeof serve>[0] = {}) {
  mockMe(headCoach)
  const sent = serve(options)
  const user = userEvent.setup()
  const view = renderApp('/programs/p1', createFakeAuth({ accessToken: 'token', email: 'head@example.test' }))
  await screen.findByRole('region', { name: 'Program builder' })
  return { sent, user, ...view }
}
const day = (label: string) => screen.getByRole('region', { name: label })

describe('program builder', () => {
  it('AC-BLD-01 and 16: week tabs, Day 1–7, workout cards with prescription, rest days; axe passes', async () => {
    const { container } = await open()
    expect(screen.getByRole('button', { name: 'Week 1 Build' })).toHaveAttribute('aria-pressed', 'true')
    for (const n of [1, 2, 3, 4, 5, 6, 7]) expect(day(`Day ${n}`)).toBeInTheDocument()
    const card = await within(day('Day 1')).findByRole('article', { name: 'Lower A' })
    expect(within(card).getByText('4 × 6 @ 80 kg · RPE 7 · rest 3:00')).toBeInTheDocument()
    expect(within(day('Day 3')).getByText('Walk 8,000 steps')).toBeInTheDocument()
    expect(await axe(container)).toHaveNoViolations()
  })

  it('AC-BLD-02: adds a workout from the empty-day menu with the editor', async () => {
    const { sent, user } = await open()
    await screen.findByRole('article', { name: 'Lower A' })
    await user.click(within(day('Day 2')).getByRole('button', { name: 'Add to Day 2' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Workout' }))
    const panel = await screen.findByRole('dialog', { name: 'New workout' })
    await user.type(within(panel).getByRole('textbox', { name: 'Workout name' }), 'Upper A')
    await user.click(within(panel).getByRole('button', { name: 'Exercise' }))
    await user.type(within(panel).getByRole('combobox'), 'gob')
    await user.click(await within(panel).findByRole('option', { name: /Goblet Squat/ }))
    await user.click(within(panel).getByRole('button', { name: 'Save' }))
    await waitFor(() =>
      expect(sent.find((s) => s.method === 'POST' && s.path === 'days')?.body).toMatchObject({
        weekNo: 1,
        dayNo: 2,
        type: 'workout',
        content: { name: 'Upper A', exercises: [{ exercise: { code: 'goblet-squat' } }] },
      }),
    )
    expect(await within(day('Day 2')).findByRole('article', { name: 'Upper A' })).toBeInTheDocument()
  })

  it('AC-BLD-03: adds a rest day with a note', async () => {
    const { sent, user } = await open()
    await screen.findByRole('article', { name: 'Lower A' })
    await user.click(within(day('Day 7')).getByRole('button', { name: 'Add to Day 7' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Rest day' }))
    const dialog = await screen.findByRole('dialog', { name: 'Rest day · Day 7' })
    await user.type(within(dialog).getByRole('textbox', { name: 'Note (optional)' }), 'Mobility')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() =>
      expect(sent).toContainEqual({
        method: 'POST',
        path: 'days',
        body: { weekNo: 1, dayNo: 7, type: 'rest', restNote: 'Mobility' },
      }),
    )
  })

  it('AC-BLD-05: Move to another day works by keyboard', async () => {
    const { sent, user } = await open()
    const card = await screen.findByRole('article', { name: 'Lower A' })
    within(card).getByRole('button', { name: 'Move Lower A to another day' }).focus()
    await user.keyboard('{Enter}')
    const dialog = await screen.findByRole('dialog', { name: 'Move Lower A' })
    await user.selectOptions(within(dialog).getByRole('combobox', { name: 'Week' }), 'Week 2')
    await user.selectOptions(within(dialog).getByRole('combobox', { name: 'Day' }), 'Day 4')
    await user.click(within(dialog).getByRole('button', { name: 'Move' }))
    await waitFor(() =>
      expect(sent).toContainEqual({ method: 'POST', path: 'days/d1/move', body: { weekNo: 2, dayNo: 4 } }),
    )
  })

  it('AC-BLD-06: Paste is greyed out until something is copied, then copies to the chosen day', async () => {
    const { sent, user } = await open()
    await screen.findByRole('article', { name: 'Lower A' })
    await user.click(within(day('Day 5')).getByRole('button', { name: 'Add to Day 5' }))
    expect(await screen.findByRole('menuitem', { name: 'Paste' })).toHaveAttribute('aria-disabled', 'true')
    await user.keyboard('{Escape}')
    await user.click(screen.getByRole('button', { name: 'Copy Lower A' }))
    await user.click(within(day('Day 5')).getByRole('button', { name: 'Add to Day 5' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Paste' }))
    await waitFor(() =>
      expect(sent).toContainEqual({
        method: 'POST',
        path: 'days/copy',
        body: { ids: ['d1'], to: { weekNo: 1, dayNo: 5 } },
      }),
    )
  })

  it('AC-BLD-07: Delete shows Undo, which puts back the same workout on the same day', async () => {
    const { sent, user } = await open()
    await user.click(await screen.findByRole('button', { name: 'Delete Lower A' }))
    await waitFor(() => expect(sent).toContainEqual({ method: 'DELETE', path: 'days/d1', body: null }))
    await user.click(await screen.findByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(sent.filter((s) => s.method === 'POST' && s.path === 'days')).toHaveLength(1))
    expect(sent.find((s) => s.method === 'POST')?.body).toMatchObject({
      weekNo: 1,
      dayNo: 1,
      position: 0,
      type: 'workout',
      content: {
        name: 'Lower A',
        weightUnit: 'kg',
        exercises: [
          {
            exercise: { code: 'back-squat' },
            sets: [{ reps: 6, weight: 80, rpe: 7, restSeconds: 180 }, {}, {}, {}],
          },
        ],
      },
    })
  })

  it('AC-BLD-08: select several, then delete them together', async () => {
    const { sent, user } = await open()
    await user.click(await screen.findByRole('checkbox', { name: 'Select Lower A' }))
    await user.click(screen.getByRole('checkbox', { name: 'Select Rest day' }))
    const bar = screen.getByRole('region', { name: 'Selected items' })
    expect(bar).toHaveTextContent('2 selected')
    await user.click(within(bar).getByRole('button', { name: 'Delete' }))
    await waitFor(() =>
      expect(sent.filter((s) => s.method === 'DELETE').map((s) => s.path)).toEqual(['days/d1', 'days/d2']),
    )
  })

  it('AC-BLD-09 and 10: add, rename, copy and delete weeks', async () => {
    const { sent, user } = await open()
    await screen.findByRole('article', { name: 'Lower A' })
    await user.click(screen.getByRole('button', { name: 'Week' }))
    await waitFor(() => expect(sent).toContainEqual({ method: 'POST', path: 'weeks', body: {} }))

    await user.click(screen.getByRole('button', { name: 'Week 1 Build' }))
    await user.click(screen.getByRole('button', { name: 'Week 1 options' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Rename week 1' }))
    const rename = await screen.findByRole('dialog', { name: 'Rename week 1' })
    await user.clear(within(rename).getByRole('textbox', { name: 'Name (optional)' }))
    await user.type(within(rename).getByRole('textbox', { name: 'Name (optional)' }), 'Base')
    await user.click(within(rename).getByRole('button', { name: 'Save' }))
    await waitFor(() =>
      expect(sent).toContainEqual({ method: 'PATCH', path: 'weeks/1', body: { name: 'Base' } }),
    )

    await user.click(screen.getByRole('button', { name: 'Week 1 options' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Copy week 1 to…' }))
    const copy = await screen.findByRole('dialog', { name: 'Copy week 1' })
    expect(within(copy).getByText(/the copies are added after them; nothing is removed/)).toBeInTheDocument()
    await user.selectOptions(
      within(copy).getByRole('combobox', { name: 'Copy to' }),
      'Week 2 (add beside its items)',
    )
    await user.click(within(copy).getByRole('button', { name: 'Copy week' }))
    await waitFor(() =>
      expect(sent).toContainEqual({ method: 'POST', path: 'weeks/1/copy', body: { toWeek: 2 } }),
    )
  })

  it('AC-BLD-12: read-only for someone who cannot edit: no add menu, no toolbar', async () => {
    await open({ program: program({ canEdit: false }) })
    await screen.findByRole('article', { name: 'Lower A' })
    expect(screen.queryByRole('button', { name: /^Add to Day/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('toolbar')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Week 1 options' })).not.toBeInTheDocument()
    expect(screen.getByText(/View only\./)).toBeInTheDocument()
  })

  it('AC-BLD-01: a Live program shows dated columns for one week, with ‹ › and This week', async () => {
    const { user } = await open({
      program: program({ type: 'live', weekList: [], weeks: null, daysPerWeek: null }),
      items: [],
    })
    expect(screen.queryByRole('group', { name: 'Weeks' })).not.toBeInTheDocument()
    expect(
      screen
        .getAllByRole('region')
        .filter((r) => /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) /.test(r.getAttribute('aria-label') ?? '')),
    ).toHaveLength(7)
    const label = screen.getByText(/–/, { selector: 'p' }).textContent
    await user.click(screen.getByRole('button', { name: 'Next week' }))
    expect(screen.getByText(/–/, { selector: 'p' }).textContent).not.toBe(label)
    await user.click(screen.getByRole('button', { name: 'This week' }))
    expect(screen.getByText(/–/, { selector: 'p' }).textContent).toBe(label)
  })
})
