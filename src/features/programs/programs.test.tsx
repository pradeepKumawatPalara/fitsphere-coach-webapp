import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { axe } from 'vitest-axe'

import type { ProgramCard, ProgramDetail } from '@/lib/api'
import { createFakeAuth } from '@/test/fake-auth'
import { API, coach, headCoach, mockMe, renderApp } from '@/test/render-app'
import { server } from '@/test/server'

// Programs page and program page (task D08.3, spec docs/specs/D08-programs.md, AC-PRG-xx).

const card = (over: Partial<ProgramCard> & { id: string; name: string }): ProgramCard => ({
  description: null,
  type: 'standard',
  level: 'intermediate',
  owner: { userId: 'u1', name: 'Rahul Mehra', initials: 'RM' },
  weeks: 8,
  daysPerWeek: { min: 4, max: 4 },
  activeClients: 0,
  clientInitials: [],
  canEdit: true,
  archived: false,
  createdAt: '2026-12-01T00:00:00.000Z',
  ...over,
})
const detail = (c: ProgramCard): ProgramDetail => ({
  ...c,
  settings: {
    clientsCanComment: true,
    clientsCanMessageCoach: true,
    clientsCanUploadVideos: false,
    showPastDays: null,
    showUpcomingDays: null,
  },
  weekList: c.type === 'standard' ? [{ weekNo: 1, name: 'Build' }] : [],
  syncToClients: true,
  pendingClients: 0,
})

const HYPER = card({
  id: 'p1',
  name: 'Hypertrophy Block A',
  description: 'Upper/lower split.',
  activeClients: 4,
  clientInitials: ['RS', 'IS', 'KS'],
})
const WOD = card({
  id: 'p2',
  name: 'Iron Gym WOD',
  type: 'live',
  level: 'all',
  weeks: null,
  daysPerWeek: null,
  activeClients: 9,
})
const HEADS = card({ id: 'p3', name: 'Head coach plan', canEdit: false })
type Sent = Array<{ method: string; path: string; body: unknown; query?: string }>

function serve(options: { programs?: ProgramCard[]; fail?: boolean } = {}) {
  const sent: Sent = []
  const programs = options.programs ?? [HYPER, WOD]
  let archived = new Set<string>()
  server.use(
    http.get(`${API}/v1/coach/programs`, ({ request }) => {
      const url = new URL(request.url)
      sent.push({ method: 'GET', path: 'programs', body: null, query: url.search })
      if (options.fail)
        return HttpResponse.json({ error: { code: 'INTERNAL', message: 'x' } }, { status: 500 })
      const q = url.searchParams.get('q')?.toLowerCase()
      const type = url.searchParams.get('type')
      let rows = programs.filter((p) => !archived.has(p.id))
      if (q) rows = rows.filter((p) => p.name.toLowerCase().includes(q))
      const counts = {
        all: rows.length,
        standard: rows.filter((p) => p.type === 'standard').length,
        live: rows.filter((p) => p.type === 'live').length,
      }
      if (type) rows = rows.filter((p) => p.type === type)
      return HttpResponse.json({ programs: rows, total: rows.length, counts })
    }),
    http.get(`${API}/v1/coach/programs/:id`, ({ params }) => {
      const p = [...programs, card({ id: 'new1', name: 'New plan', weeks: 1, daysPerWeek: null })].find(
        (x) => x.id === params.id,
      )
      return p
        ? HttpResponse.json({ program: detail(p) })
        : HttpResponse.json({ error: { code: 'NOT_FOUND', message: 'x' } }, { status: 404 })
    }),
    http.post(`${API}/v1/coach/programs`, async ({ request }) => {
      const body = await request.json()
      sent.push({ method: 'POST', path: 'programs', body })
      return HttpResponse.json(
        { program: detail(card({ id: 'new1', name: 'New plan', weeks: 1, daysPerWeek: null })) },
        { status: 201 },
      )
    }),
    http.patch(`${API}/v1/coach/programs/:id`, async ({ request, params }) => {
      const body = await request.json()
      sent.push({ method: 'PATCH', path: `programs/${String(params.id)}`, body })
      const p = programs.find((x) => x.id === params.id) ?? HYPER
      return HttpResponse.json({ program: detail(p) })
    }),

    http.post(`${API}/v1/coach/programs/:id/archive`, ({ params }) => {
      sent.push({ method: 'POST', path: `programs/${String(params.id)}/archive`, body: null })
      archived = new Set([...archived, String(params.id)])
      return new HttpResponse(null, { status: 204 })
    }),
    http.post(`${API}/v1/coach/programs/:id/restore`, ({ params }) => {
      sent.push({ method: 'POST', path: `programs/${String(params.id)}/restore`, body: null })
      archived = new Set([...archived].filter((id) => id !== params.id))
      return new HttpResponse(null, { status: 204 })
    }),
  )
  return sent
}

const auth = (email = 'head@example.test') => createFakeAuth({ accessToken: 'token', email })

function openPage(path = '/programs', role = headCoach, options: Parameters<typeof serve>[0] = {}) {
  mockMe(role)
  const sent = serve(options)
  const user = userEvent.setup()
  const view = renderApp(path, auth(role === headCoach ? 'head@example.test' : 'coach@example.test'))
  return { sent, user, ...view }
}

describe('Programs page', () => {
  it('shows the cards with type, length, rhythm, level, clients and owner, and passes axe', async () => {
    const { container } = openPage()
    const hyper = (await screen.findByRole('button', { name: 'Hypertrophy Block A' })).closest('article')
    if (!hyper) throw new Error('no card')
    const c = within(hyper)
    expect(c.getByText('STANDARD')).toBeInTheDocument()
    expect(c.getByText('8 WK')).toBeInTheDocument()
    expect(c.getByText('4 days a week')).toBeInTheDocument()
    expect(c.getByText('Intermediate')).toBeInTheDocument()
    expect(c.getByText('4 active')).toBeInTheDocument()
    expect(c.getByText('By Rahul Mehra')).toBeInTheDocument()
    const wod = screen.getByRole('button', { name: 'Iron Gym WOD' }).closest('article')
    if (!wod) throw new Error('no card')
    expect(within(wod).getByText('LIVE')).toBeInTheDocument()
    expect(within(wod).getByText('DAILY')).toBeInTheDocument()
    expect(within(wod).getByText('Calendar dates')).toBeInTheDocument()
    expect(within(wod).getByText('All levels')).toBeInTheDocument()
    expect(screen.getByText('Build once, give to many clients. 2 by Iron Gym. Ready-made by FitSphere: coming soon.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^All/ })).toHaveTextContent('All2')
    expect(await axe(container)).toHaveNoViolations()
  })

  it('styles the cards as board "04 · Programs · DARK": purple LIVE tag and top, grey level pill', async () => {
    openPage()
    const wod = (await screen.findByRole('button', { name: 'Iron Gym WOD' })).closest('article')
    if (!wod) throw new Error('no card')
    expect(within(wod).getByText('LIVE')).toHaveClass('bg-av-purple')
    expect(wod.firstElementChild).toHaveClass('bg-tile-purple')
    expect(within(wod).getByText('All levels')).toHaveClass('rounded-full', 'bg-field', 'text-muted-foreground')
    const hyper = screen.getByRole('button', { name: 'Hypertrophy Block A' }).closest('article')
    if (!hyper) throw new Error('no card')
    expect(within(hyper).getByText('STANDARD')).toHaveClass('bg-white/60')
    expect(hyper.firstElementChild).not.toHaveClass('bg-tile-purple')
  })

  it('shows "Show FitSphere templates" ticked but doing nothing yet, with a coming-soon tip (templates not in the MVP)', async () => {
    const { user } = openPage()
    const templates = await screen.findByRole('checkbox', { name: /Show FitSphere templates/ })
    expect(templates).toBeChecked()
    expect(templates).toHaveAttribute('aria-disabled', 'true')
    await user.hover(templates)
    expect(await screen.findByRole('tooltip')).toHaveTextContent('FitSphere templates are coming soon')
    // a click changes nothing
    await user.click(templates)
    expect(templates).toBeChecked()
    expect(screen.getByText(/FitSphere templates \(coming soon\) will open as a copy you can edit/)).toBeInTheDocument()
  })

  it('AC-PRG-05: search, type and level go to the API and into the URL', async () => {
    const { sent, user, router } = openPage()
    await screen.findByText('Hypertrophy Block A')
    await user.type(screen.getByRole('textbox', { name: 'Search programs' }), 'wod')
    await waitFor(() => expect(sent.some((s) => s.query?.includes('q=wod'))).toBe(true))
    expect(await screen.findByRole('button', { name: 'Iron Gym WOD' })).toBeInTheDocument()
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Hypertrophy Block A' })).not.toBeInTheDocument(),
    )
    await user.click(screen.getByRole('button', { name: /^Live/ }))
    await user.selectOptions(screen.getByRole('combobox', { name: 'Level' }), 'beginner')
    await waitFor(() =>
      expect(sent.some((s) => s.query?.includes('type=live') && s.query.includes('level=beginner'))).toBe(
        true,
      ),
    )
    expect(router.state.location.search).toMatchObject({ q: 'wod', type: 'live', level: 'beginner' })
  })

  it('AC-PRG-05: filters in the URL are used on load', async () => {
    const { sent } = openPage('/programs?type=live&level=beginner')
    await waitFor(() =>
      expect(sent.some((s) => s.query?.includes('type=live') && s.query.includes('level=beginner'))).toBe(
        true,
      ),
    )
    expect(screen.getByRole('button', { name: /^Live/ })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('combobox', { name: 'Level' })).toHaveValue('beginner')
  })
  it('keeps the filters when coming back from a program or the side menu, until a reload', async () => {
    const { user, router } = openPage()
    await screen.findByText('Hypertrophy Block A')
    await user.click(screen.getByRole('button', { name: /^Standard/ }))
    await user.selectOptions(screen.getByRole('combobox', { name: 'Level' }), 'intermediate')

    // into a program and back with "‹ Programs"
    await user.click(await screen.findByRole('button', { name: 'Hypertrophy Block A' }))
    await screen.findByRole('heading', { name: 'Hypertrophy Block A' })
    await user.click(screen.getByRole('button', { name: 'Programs' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/programs'))
    expect(await screen.findByRole('button', { name: /^Standard/ })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('combobox', { name: 'Level' })).toHaveValue('intermediate')

    // away to another page and back from the side menu
    await router.navigate({ to: '/coaches' })
    await router.navigate({ to: '/programs' })
    expect(router.state.location.search).toMatchObject({ type: 'standard', level: 'intermediate' })

    // clearing is remembered too
    await user.click(await screen.findByRole('button', { name: /^All/ }))
    await user.selectOptions(screen.getByRole('combobox', { name: 'Level' }), 'any')
    await router.navigate({ to: '/coaches' })
    await router.navigate({ to: '/programs' })
    expect(router.state.location.search).toEqual({})
  })
  it('AC-PRG-18: "/" focuses the search', async () => {
    const { user } = openPage()
    await screen.findByText('Hypertrophy Block A')
    await user.keyboard('/')
    expect(screen.getByRole('textbox', { name: 'Search programs' })).toHaveFocus()
  })

  it("AC-PRG-08: a head coach's program shows View, and its menu has no Settings or Archive", async () => {
    const { user } = openPage('/programs', coach, { programs: [HEADS] })
    expect(await screen.findByRole('button', { name: 'View Head coach plan' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit Head coach plan' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'More for Head coach plan' }))
    expect(await screen.findByRole('menuitem', { name: 'Open' })).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: /Duplicate|Use a copy/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: 'Settings' })).not.toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: 'Archive' })).not.toBeInTheDocument()
  })

  it('AC-PRG-17: empty gym says so and offers Add program', async () => {
    openPage('/programs', headCoach, { programs: [] })
    expect(await screen.findByText('No programs yet')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Add program' })).toHaveLength(2)
  })

  it('AC-PRG-17: no match offers Clear filters', async () => {
    const { user, router } = openPage('/programs?q=zzz')
    expect(await screen.findByText('No programs match')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Clear filters' }))
    await waitFor(() => expect(router.state.location.search).toEqual({}))
    expect(await screen.findByText('Hypertrophy Block A')).toBeInTheDocument()
  })

  it('AC-PRG-17: an error offers Retry', async () => {
    const { sent, user } = openPage('/programs', headCoach, { fail: true })
    expect(await screen.findByText('We could not load your programs')).toBeInTheDocument()
    const before = sent.length
    await user.click(screen.getByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(sent.length).toBeGreaterThan(before))
  })
})

describe('Add program', () => {
  it('AC-PRG-03: needs a name, then creates a Live program and opens it', async () => {
    const { sent, user, router } = openPage()
    await screen.findByText('Hypertrophy Block A')
    await user.click(screen.getAllByRole('button', { name: 'Add program' })[0] as HTMLElement)
    const dialog = await screen.findByRole('dialog', { name: 'Add program' })
    expect(await axe(dialog)).toHaveNoViolations()
    await user.click(within(dialog).getByRole('button', { name: 'Create and add workouts' }))
    expect(await within(dialog).findByText('Give the program a name.')).toBeInTheDocument()
    expect(sent.some((s) => s.method === 'POST')).toBe(false)

    await user.type(within(dialog).getByRole('textbox', { name: 'Name' }), '  Morning WOD  ')
    await user.type(within(dialog).getByRole('textbox', { name: 'Description' }), 'Daily class')
    await user.click(within(dialog).getByRole('radio', { name: /Live/ }))
    await user.click(within(dialog).getByRole('radio', { name: 'Beginner' }))
    await user.click(within(dialog).getByRole('button', { name: 'Create and add workouts' }))
    await waitFor(() =>
      expect(sent).toContainEqual({
        method: 'POST',
        path: 'programs',
        body: { name: 'Morning WOD', description: 'Daily class', type: 'live', level: 'beginner' },
      }),
    )
    await waitFor(() => expect(router.state.location.pathname).toBe('/programs/new1'))
  })
})

describe('Settings and archive from the card menu', () => {
  it('AC-PRG-11: saves the switches and visibility', async () => {
    const { sent, user } = openPage()
    await screen.findByText('Hypertrophy Block A')
    await user.click(screen.getByRole('button', { name: 'More for Hypertrophy Block A' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Settings' }))
    const dialog = await screen.findByRole('dialog', { name: 'Program settings' })
    await user.click(await within(dialog).findByRole('switch', { name: /Clients can upload videos/ }))
    await user.selectOptions(
      within(dialog).getByRole('combobox', { name: 'Show upcoming' }),
      'This week only',
    )
    await user.selectOptions(within(dialog).getByRole('combobox', { name: 'Show past workouts' }), 'None')
    expect(await axe(dialog)).toHaveNoViolations()
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() =>
      expect(sent).toContainEqual({
        method: 'PATCH',
        path: 'programs/p1',
        body: {
          clientsCanComment: true,
          clientsCanMessageCoach: true,
          clientsCanUploadVideos: true,
          showPastDays: 0,
          showUpcomingDays: 7,
        },
      }),
    )
  })

  it('AC-PRG-14: asks before archiving, archives, and Undo restores', async () => {
    const { sent, user } = openPage()
    await screen.findByText('Hypertrophy Block A')
    await user.click(screen.getByRole('button', { name: 'More for Hypertrophy Block A' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Archive' }))
    const dialog = await screen.findByRole('dialog', { name: 'Archive Hypertrophy Block A?' })
    expect(within(dialog).getByText(/the 4 clients on it keep their calendars/)).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Archive program' }))
    await waitFor(() =>
      expect(sent).toContainEqual({ method: 'POST', path: 'programs/p1/archive', body: null }),
    )
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Hypertrophy Block A' })).not.toBeInTheDocument(),
    )
    await user.click(await screen.findByRole('button', { name: 'Undo' }))
    await waitFor(() =>
      expect(sent).toContainEqual({ method: 'POST', path: 'programs/p1/restore', body: null }),
    )
    expect(await screen.findByRole('button', { name: 'Hypertrophy Block A' })).toBeInTheDocument()
  })
})

describe('Program page', () => {
  it('shows the header; Edit details saves without a type field', async () => {
    const { sent, user, container } = openPage('/programs/p1')
    expect(await screen.findByRole('heading', { name: 'Hypertrophy Block A' })).toBeInTheDocument()
    expect(screen.getByText('8 weeks · 4 days a week')).toBeInTheDocument()
    expect(screen.getByText('4 active clients')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Assign program' })).toBeEnabled() // P4
    expect(await axe(container)).toHaveNoViolations()
    await user.click(screen.getByRole('button', { name: 'Edit details' }))
    const dialog = await screen.findByRole('dialog', { name: 'Edit details' })
    expect(within(dialog).queryByRole('radio', { name: /Standard|Live/ })).not.toBeInTheDocument()
    const name = within(dialog).getByRole('textbox', { name: 'Name' })
    await user.clear(name)
    await user.type(name, 'Hypertrophy B')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() =>
      expect(sent).toContainEqual({
        method: 'PATCH',
        path: 'programs/p1',
        body: { name: 'Hypertrophy B', description: 'Upper/lower split.', level: 'intermediate' },
      }),
    )
  })

  it("AC-PRG-08 and 09: a head coach's program opens read-only for a coach, still assignable, with no copying", async () => {
    openPage('/programs/p3', coach, { programs: [HEADS] })
    expect(await screen.findByRole('heading', { name: 'Head coach plan' })).toBeInTheDocument()
    expect(screen.getByText('View only')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit details' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Settings' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Archive program' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Assign program' })).toBeEnabled()
    expect(screen.queryByRole('button', { name: /Duplicate|Use a copy/ })).not.toBeInTheDocument()
  })
  it('AC-PRG-21: a program the caller may not see says it is not available', async () => {
    openPage('/programs/zzz', coach)
    expect(await screen.findByText('This program is not available')).toBeInTheDocument()
  })
})
