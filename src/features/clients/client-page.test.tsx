import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { axe } from 'vitest-axe'

import { createFakeAuth } from '@/test/fake-auth'
import { AISHA, ARCHIVED, CLIENT_ID, note, serveClient } from '@/test/client-fixtures'
import { API, coach, headCoach, mockMe, renderApp } from '@/test/render-app'
import { server } from '@/test/server'

// Task D05.2 (CW-ADR-035): the client page, its Profile and settings tab, and private notes.

const auth = () => createFakeAuth({ accessToken: 'token', email: 'head@example.test' })
const at = (tab: string) => `/clients/${CLIENT_ID}/${tab}`

describe('client page', () => {
  it('shows who the client is and how they are doing, with the sections of the board', async () => {
    mockMe(headCoach)
    serveClient()
    renderApp(at('calendar'), auth())

    const header = await screen.findByRole('region', { name: 'Client' })
    expect(within(header).getByRole('heading', { name: 'Aisha Khan' })).toBeInTheDocument()
    expect(within(header).getByText(/Neha Kapoor · Fat loss · client since 2 Mar 2026/)).toBeInTheDocument()
    expect(within(header).getByText('Streak 4 · best 20')).toBeInTheDocument()
    expect(within(header).getByText('VIP')).toBeInTheDocument()
    // chat is not in the MVP: Message is only a button for now, and says so when pressed
    await userEvent.setup().click(within(header).getByRole('button', { name: 'Message' }))
    expect(await screen.findByText('Messages are coming soon.')).toBeInTheDocument()

    const tabs = screen.getByRole('navigation', { name: 'Client sections' })
    // only Calendar and Profile and settings for now (owner, 2 Dec 2026); the other eight come back as they are built
    expect(
      within(tabs)
        .getAllByRole('link')
        .map((l) => l.textContent),
    ).toEqual(['Calendar', 'Profile and settings'])
    expect(within(tabs).getByRole('link', { name: 'Calendar' })).toHaveAttribute('aria-current', 'page')
  })

  it('has an Assign program button in the header that opens the same dialog as Program in the calendar', async () => {
    mockMe(headCoach)
    serveClient()
    renderApp(at('calendar'), auth())
    const header = await screen.findByRole('region', { name: 'Client' })
    await userEvent.setup().click(within(header).getByRole('button', { name: 'Assign program' }))
    const dialog = await screen.findByRole('dialog', { name: 'Assign program' })
    expect(within(dialog).getByText(/on Aisha Khan's calendar/)).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Assign' })).toBeDisabled()
  })

  it('a hidden section still says it is coming soon when opened from a direct link', async () => {
    mockMe(headCoach)
    serveClient()
    renderApp(at('food-log'), auth())
    expect(await screen.findByText('Food log is coming soon')).toBeInTheDocument()
    const tabs = screen.getByRole('navigation', { name: 'Client sections' })
    expect(within(tabs).queryByRole('link', { name: 'Food log' })).not.toBeInTheDocument()
  })

  it('tells an unknown client apart from a failure, and offers Retry for a failure', async () => {
    mockMe(headCoach)
    server.use(
      http.get(`${API}/v1/coach/clients/${CLIENT_ID}`, () =>
        HttpResponse.json({ error: { code: 'NOT_FOUND', message: 'x' } }, { status: 404 }),
      ),
    )
    renderApp(at('calendar'), auth())
    expect(await screen.findByText('We could not find this client')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'All clients' })).toBeInTheDocument()
  })

  it('shows an error with Retry when the client cannot be loaded', async () => {
    mockMe(headCoach)
    let calls = 0
    server.use(
      http.get(`${API}/v1/coach/clients/${CLIENT_ID}`, () => {
        calls += 1
        return calls === 1
          ? HttpResponse.json({ error: { code: 'INTERNAL', message: 'x' } }, { status: 500 })
          : HttpResponse.json(AISHA)
      }),
    )
    const user = userEvent.setup()
    renderApp(at('calendar'), auth())
    expect(await screen.findByRole('alert')).toHaveTextContent('We could not load this client')
    await user.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByRole('heading', { name: 'Aisha Khan' })).toBeInTheDocument()
  })
})

describe('Profile and settings tab', () => {
  it('shows the coach, the goal, the tags and the services, and no contact details', async () => {
    mockMe(headCoach)
    serveClient()
    const { container } = renderApp(at('profile'), auth())

    const coaching = await screen.findByRole('region', { name: 'Coaching' })
    expect(within(coaching).getByText('Neha Kapoor')).toBeInTheDocument()
    expect(within(coaching).getByText('Fat loss')).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Tags' })).getByText('VIP')).toBeInTheDocument()
    expect(await screen.findByRole('switch', { name: /Training/ })).toBeChecked()
    expect(screen.queryByText(/u2@example\.test/)).not.toBeInTheDocument() // the coach is shown by name, and nothing of the client app is
    expect(await axe(container)).toHaveNoViolations()
  })

  it('shows the personal details, the address and the daily targets the coach typed when adding the client', async () => {
    mockMe(headCoach)
    serveClient()
    const { container } = renderApp(at('profile'), auth())

    const personal = await screen.findByRole('region', { name: 'Personal details & address' })
    expect(await within(personal).findByText('aisha.khan@example.test')).toBeInTheDocument()
    expect(within(personal).getByText('+91 98765 43210')).toBeInTheDocument()
    expect(within(personal).getByText(/14 Mar 1994 · \d+ years/)).toBeInTheDocument()
    expect(within(personal).getByText('Female · 162 cm')).toBeInTheDocument()
    expect(within(personal).getByText('B-204, Lotus Residency')).toBeInTheDocument()
    expect(within(personal).getByText('Noida, Uttar Pradesh 201301')).toBeInTheDocument()
    const targets = screen.getByRole('region', { name: 'Daily targets' })
    expect(await within(targets).findByText('1,700')).toBeInTheDocument()
    expect(within(targets).getByText('3.0')).toBeInTheDocument() // water, in litres
    expect(within(targets).getByText('68.5 → 62')).toBeInTheDocument()
    expect(await axe(container)).toHaveNoViolations()
  })

  it("lists each target's history with the date and who set it (CW-ADR-046)", async () => {
    mockMe(headCoach)
    serveClient()
    const user = userEvent.setup()
    const { container } = renderApp(at('profile'), auth())
    const targets = await screen.findByRole('region', { name: 'Daily targets' })
    await user.click(await within(targets).findByText('Target history (3)'))
    expect(within(targets).getByText('Protein · 110 g')).toBeInTheDocument()
    expect(within(targets).getByText('1 Dec 2026 · Neha Kapoor')).toBeInTheDocument()
    expect(within(targets).getByText('10 Nov 2026 · the client')).toBeInTheDocument() // the client's own value
    expect(within(targets).getByText('Goal weight · 62 kg')).toBeInTheDocument()
    expect(await axe(container)).toHaveNoViolations()
  })

  it('edits the personal details in a drawer and sends only what changed', async () => {
    mockMe(headCoach)
    const sent = serveClient()
    const user = userEvent.setup()
    renderApp(at('profile'), auth())
    await user.click(await screen.findByRole('button', { name: 'Edit personal details' }))
    const drawer = await screen.findByRole('dialog', { name: 'Edit personal details' })
    expect(within(drawer).getByText('aisha.khan@example.test')).toBeInTheDocument() // shown, not editable
    expect(within(drawer).queryByRole('textbox', { name: /email/i })).not.toBeInTheDocument()
    const save = within(drawer).getByRole('button', { name: 'Save' })
    expect(save).toBeDisabled()
    const phone = within(drawer).getByLabelText('Phone')
    await user.clear(phone)
    await user.type(phone, '98111 22233')
    await user.click(save)
    await waitFor(() =>
      expect(sent).toContainEqual({
        method: 'PATCH',
        path: 'details',
        body: { profile: { phone: '9811122233' } },
      }),
    )
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Edit personal details' })).not.toBeInTheDocument(),
    )
  })

  it('refuses a part of an address in the drawer and sends nothing', async () => {
    mockMe(headCoach)
    const sent = serveClient()
    const user = userEvent.setup()
    renderApp(at('profile'), auth())
    await user.click(await screen.findByRole('button', { name: 'Edit personal details' }))
    const drawer = await screen.findByRole('dialog', { name: 'Edit personal details' })
    const pin = within(drawer).getByLabelText('PIN code')
    await user.clear(pin)
    await user.type(pin, '12')
    await user.click(within(drawer).getByRole('button', { name: 'Save' }))
    expect(
      await within(drawer).findByText('A PIN code has 6 digits and does not start with 0.'),
    ).toBeInTheDocument()
    // a PIN starting with 0 is one the client app drops (FitSphere D-184)
    await user.clear(pin)
    await user.type(pin, '012345')
    await user.click(within(drawer).getByRole('button', { name: 'Save' }))
    expect(
      await within(drawer).findByText('A PIN code has 6 digits and does not start with 0.'),
    ).toBeInTheDocument()
    expect(sent.some((s) => s.path === 'details')).toBe(false)
  })

  it('lets the coach change the client name in the drawer and sends only the changed part (CW-ADR-048)', async () => {
    mockMe(headCoach)
    const sent = serveClient()
    const user = userEvent.setup()
    renderApp(at('profile'), auth())
    await user.click(await screen.findByRole('button', { name: 'Edit personal details' }))
    const drawer = await screen.findByRole('dialog', { name: 'Edit personal details' })
    const last = within(drawer).getByLabelText('Last name')
    expect(within(drawer).getByLabelText('First name')).toHaveValue('Aisha')
    await user.clear(last)
    await user.type(last, 'Khan-Rao')
    await user.click(within(drawer).getByRole('button', { name: 'Save' }))
    await waitFor(() =>
      expect(sent.find((s) => s.path === 'details')?.body).toEqual({ profile: { lastName: 'Khan-Rao' } }),
    )
  })

  it('edits the daily targets and sends only the changed numbers', async () => {
    mockMe(headCoach)
    const sent = serveClient()
    const user = userEvent.setup()
    renderApp(at('profile'), auth())
    await user.click(await screen.findByRole('button', { name: 'Edit daily targets' }))
    const drawer = await screen.findByRole('dialog', { name: 'Edit daily targets' })
    const calories = within(drawer).getByLabelText('Calories (kcal)')
    await user.clear(calories)
    await user.type(calories, '1800')
    await user.click(within(drawer).getByRole('button', { name: 'Save' }))
    await waitFor(() =>
      expect(sent).toContainEqual({
        method: 'PATCH',
        path: 'details',
        body: { targets: { calories: 1800 } },
      }),
    )
  })

  it('says so when changing details is not switched on, and keeps the drawer open', async () => {
    mockMe(headCoach)
    serveClient()
    server.use(
      http.patch(`${API}/v1/coach/clients/${CLIENT_ID}/details`, () =>
        HttpResponse.json({ error: { code: 'DETAILS_UNAVAILABLE', message: 'x' } }, { status: 503 }),
      ),
    )
    const user = userEvent.setup()
    renderApp(at('profile'), auth())
    await user.click(await screen.findByRole('button', { name: 'Edit daily targets' }))
    const drawer = await screen.findByRole('dialog', { name: 'Edit daily targets' })
    const steps = within(drawer).getByLabelText('Steps')
    await user.clear(steps)
    await user.type(steps, '9000')
    await user.click(within(drawer).getByRole('button', { name: 'Save' }))
    expect(await within(drawer).findByRole('alert')).toHaveTextContent('not switched on yet')
  })

  it('shows a short message instead of the details when the API will not give them, and the rest still works', async () => {
    mockMe(headCoach)
    serveClient(AISHA, { details: 'unavailable' })
    renderApp(at('profile'), auth())
    const personal = await screen.findByRole('region', { name: 'Personal details & address' })
    expect(await within(personal).findByText('These details are not available')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit personal details' })).not.toBeInTheDocument()
    expect(await screen.findByRole('switch', { name: /Training/ })).toBeChecked()
  })

  it('saves only the services that changed, and keeps Save off until something changes', async () => {
    mockMe(headCoach)
    const sent = serveClient()
    const user = userEvent.setup()
    renderApp(at('profile'), auth())
    const save = await screen.findByRole('button', { name: 'Save changes' })
    expect(save).toBeDisabled()
    await user.click(await screen.findByRole('switch', { name: /Nutrition/ }))
    expect(await screen.findByText('1 unsaved change')).toBeInTheDocument()
    expect(save).toBeEnabled()
    await user.click(save)
    await waitFor(() =>
      expect(sent).toContainEqual({ method: 'PATCH', path: 'services', body: { nutrition: false } }),
    )
  })

  it('edits the tags of the client', async () => {
    mockMe(headCoach)
    const sent = serveClient()
    const user = userEvent.setup()
    renderApp(at('profile'), auth())
    await user.click(await screen.findByRole('button', { name: 'Edit tags' }))
    const dialog = await screen.findByRole('dialog', { name: 'Tags for Aisha Khan' })
    expect(await within(dialog).findByRole('checkbox', { name: /VIP/ })).toBeChecked()
    await user.click(within(dialog).getByRole('checkbox', { name: /Competition/ }))
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() =>
      expect(sent).toContainEqual({ method: 'PATCH', path: 'tags', body: { tagIds: ['t1', 't2'] } }),
    )
  })

  it('removes a tag straight from its chip', async () => {
    mockMe(headCoach)
    const sent = serveClient()
    const user = userEvent.setup()
    renderApp(at('profile'), auth())
    await user.click(await screen.findByRole('button', { name: 'Remove tag VIP' }))
    await waitFor(() => expect(sent).toContainEqual({ method: 'PATCH', path: 'tags', body: { tagIds: [] } }))
  })

  it('archives the client after asking, and says nothing is deleted', async () => {
    mockMe(headCoach)
    const sent = serveClient()
    const user = userEvent.setup()
    renderApp(at('profile'), auth())
    await user.click(await screen.findByRole('button', { name: 'Archive client' }))
    const dialog = await screen.findByRole('dialog', { name: 'Archive Aisha Khan?' })
    expect(within(dialog).getByText(/Nothing is deleted/)).toBeInTheDocument()
    expect(sent.some((s) => s.path === 'archive')).toBe(false) // asking first
    await user.click(within(dialog).getByRole('button', { name: 'Archive client' }))
    await waitFor(() => expect(sent).toContainEqual({ method: 'POST', path: 'archive', body: null }))
  })

  it('offers Restore for an archived client, and does not offer to change services', async () => {
    mockMe(headCoach)
    const sent = serveClient(ARCHIVED)
    server.use(http.get(`${API}/v1/coach/coaches`, () => HttpResponse.json({ coaches: [] })))
    const user = userEvent.setup()
    renderApp(at('profile'), auth())
    expect(await screen.findByText(/Restore this client to change their services/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Archive client' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Restore client' }))
    const dialog = await screen.findByRole('dialog', { name: 'Restore Aisha Khan?' })
    await user.click(within(dialog).getByRole('button', { name: 'Restore client' }))
    await waitFor(() => expect(sent).toContainEqual({ method: 'POST', path: 'restore', body: {} }))
  })

  it('asks the head coach to choose a coach when the previous coach has left', async () => {
    mockMe(headCoach)
    const sent = serveClient(ARCHIVED)
    let first = true
    server.use(
      http.get(`${API}/v1/coach/coaches`, () =>
        HttpResponse.json({
          coaches: [
            {
              id: 'm3',
              userId: 'u3',
              role: 'coach',
              status: 'active',
              displayName: 'Arjun Rao',
              email: 'u3@example.test',
              clientCount: 1,
            },
          ],
        }),
      ),
      http.post(`${API}/v1/coach/clients/${CLIENT_ID}/restore`, async ({ request }) => {
        const body = await request.json()
        sent.push({ method: 'POST', path: 'restore', body })
        if (first) {
          first = false
          return HttpResponse.json({ error: { code: 'COACH_REQUIRED', message: 'x' } }, { status: 409 })
        }
        return new HttpResponse(null, { status: 204 })
      }),
    )
    const user = userEvent.setup()
    renderApp(at('profile'), auth())
    await user.click(await screen.findByRole('button', { name: 'Restore client' }))
    const dialog = await screen.findByRole('dialog', { name: 'Restore Aisha Khan?' })
    await user.click(within(dialog).getByRole('button', { name: 'Restore client' }))
    expect(await within(dialog).findByText(/previous coach has left/)).toBeInTheDocument()
    const confirm = within(dialog).getByRole('button', { name: 'Restore client' })
    expect(confirm).toBeDisabled()
    await user.selectOptions(within(dialog).getByRole('combobox', { name: 'Coach' }), 'u3')
    await user.click(confirm)
    await waitFor(() =>
      expect(sent.at(-1)).toEqual({ method: 'POST', path: 'restore', body: { coachUserId: 'u3' } }),
    )
  })

  it('tells a plain coach to ask the head coach when the previous coach has left', async () => {
    mockMe(coach)
    serveClient(ARCHIVED)
    server.use(
      http.post(`${API}/v1/coach/clients/${CLIENT_ID}/restore`, () =>
        HttpResponse.json({ error: { code: 'COACH_REQUIRED', message: 'x' } }, { status: 409 }),
      ),
    )
    const user = userEvent.setup()
    renderApp(at('profile'), createFakeAuth({ accessToken: 'token', email: 'coach@example.test' }))
    await user.click(await screen.findByRole('button', { name: 'Restore client' }))
    const dialog = await screen.findByRole('dialog', { name: 'Restore Aisha Khan?' })
    await user.click(within(dialog).getByRole('button', { name: 'Restore client' }))
    expect(
      await within(dialog).findByText('Their coach has left. Ask the head coach to restore them.'),
    ).toBeInTheDocument()
    expect(within(dialog).queryByRole('combobox')).not.toBeInTheDocument()
  })
})

describe('private notes', () => {
  const mine = note({
    id: 'n1',
    body: 'Knee is sore on squats',
    mine: true,
    author: { userId: 'u1', name: 'Rahul Mehra' },
  })
  const theirs = note({ id: 'n2', body: 'Prefers morning sessions', createdAt: '2026-11-25T10:00:00.000Z' })
  const pinned = note({
    id: 'n3',
    body: 'Allergic to peanuts',
    pinned: true,
    createdAt: '2026-10-01T10:00:00.000Z',
  })

  it('lists the notes, pinned first, with who wrote them, and says the client never sees them', async () => {
    mockMe(headCoach)
    serveClient(undefined, { notes: [pinned, theirs, mine] })
    const { container } = renderApp(at('notes'), auth())

    const section = await screen.findByRole('region', { name: 'Private notes' })
    expect(within(section).getByText(/The client never sees them/)).toBeInTheDocument()
    const items = await within(section).findAllByRole('listitem')
    expect(items.map((li) => within(li).getByText(/Allergic|Prefers|Knee/).textContent)).toEqual([
      'Allergic to peanuts',
      'Prefers morning sessions',
      'Knee is sore on squats',
    ])
    expect(within(items[0] as HTMLElement).getByText('Pinned')).toBeInTheDocument()
    expect(within(items[1] as HTMLElement).getByText(/Neha Kapoor · 25 Nov 2026/)).toBeInTheDocument()
    expect(within(items[2] as HTMLElement).getByText(/You · 20 Nov 2026/)).toBeInTheDocument()
    // check-ins are not built yet, and the page says so
    expect(screen.getByRole('region', { name: 'Check-ins' })).toHaveTextContent('Coming soon')
    expect(await axe(container)).toHaveNoViolations()
  })

  it('adds a note, pinned if asked, and trims it; the button waits for some text', async () => {
    mockMe(headCoach)
    const sent = serveClient()
    const user = userEvent.setup()
    renderApp(at('notes'), auth())
    const add = await screen.findByRole('button', { name: 'Add note' })
    expect(add).toBeDisabled()
    await user.type(screen.getByRole('textbox', { name: 'Add a private note' }), '  Prefers early mornings  ')
    await user.click(screen.getByRole('checkbox', { name: 'Pin this note' }))
    await user.click(add)
    await waitFor(() =>
      expect(sent).toContainEqual({
        method: 'POST',
        path: 'notes',
        body: { body: 'Prefers early mornings', pinned: true },
      }),
    )
    expect(await screen.findByText('Prefers early mornings')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Add a private note' })).toHaveValue('')
  })

  it('shows an empty state with a hint', async () => {
    mockMe(headCoach)
    serveClient()
    renderApp(at('notes'), auth())
    expect(await screen.findByText('No notes yet')).toBeInTheDocument()
  })

  it('pins and unpins any note', async () => {
    mockMe(headCoach)
    const sent = serveClient(undefined, { notes: [theirs] })
    const user = userEvent.setup()
    renderApp(at('notes'), auth())
    await user.click(await screen.findByRole('button', { name: 'Pin' }))
    await waitFor(() =>
      expect(sent).toContainEqual({ method: 'PATCH', path: 'notes/n2', body: { pinned: true } }),
    )
    expect(await screen.findByRole('button', { name: 'Unpin' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('lets the author edit the text, and not anyone else', async () => {
    mockMe(headCoach)
    const sent = serveClient(undefined, { notes: [theirs, mine] })
    const user = userEvent.setup()
    renderApp(at('notes'), auth())
    await screen.findByText('Knee is sore on squats')
    // one Edit button: only the note this person wrote
    expect(screen.getAllByRole('button', { name: 'Edit' })).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: 'Edit' }))
    const box = screen.getByRole('textbox', { name: 'Edit note' })
    await user.clear(box)
    await user.type(box, 'Knee is better')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() =>
      expect(sent).toContainEqual({ method: 'PATCH', path: 'notes/n1', body: { body: 'Knee is better' } }),
    )
    expect(await screen.findByText(/edited 30 Nov 2026/)).toBeInTheDocument()
  })

  it('lets the head coach delete any note after asking, and a coach only their own', async () => {
    mockMe(headCoach)
    const sent = serveClient(undefined, { notes: [theirs] })
    const user = userEvent.setup()
    const view = renderApp(at('notes'), auth())
    await user.click(await screen.findByRole('button', { name: 'Delete' }))
    expect(sent.some((s) => s.method === 'DELETE')).toBe(false) // asking first
    await user.click(screen.getByRole('button', { name: 'Delete note' }))
    await waitFor(() => expect(sent).toContainEqual({ method: 'DELETE', path: 'notes/n2', body: null }))
    expect(await screen.findByText('No notes yet')).toBeInTheDocument()
    view.unmount()

    mockMe(coach)
    serveClient(undefined, { notes: [theirs] })
    renderApp(at('notes'), createFakeAuth({ accessToken: 'token', email: 'coach@example.test' }))
    await screen.findByText('Prefers morning sessions')
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument()
  })

  it('keeps the notes readable but locked for an archived client', async () => {
    mockMe(headCoach)
    serveClient(ARCHIVED, { notes: [mine] })
    renderApp(at('notes'), auth())
    expect(await screen.findByText('Knee is sore on squats')).toBeInTheDocument()
    expect(
      screen.getByText(/This client is archived. Restore them to add or change notes/),
    ).toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: 'Add a private note' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Pin' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Edit' })).toBeDisabled()
  })

  it('shows what went wrong when a note cannot be added', async () => {
    mockMe(headCoach)
    serveClient()
    server.use(
      http.post(`${API}/v1/coach/clients/${CLIENT_ID}/notes`, () =>
        HttpResponse.json({ error: { code: 'INTERNAL', message: 'x' } }, { status: 500 }),
      ),
    )
    const user = userEvent.setup()
    renderApp(at('notes'), auth())
    await user.type(await screen.findByRole('textbox', { name: 'Add a private note' }), 'Hello')
    await user.click(screen.getByRole('button', { name: 'Add note' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('We could not save that. Try again.')
    expect(screen.getByRole('textbox', { name: 'Add a private note' })).toHaveValue('Hello') // nothing is lost
  })

  it('shows an error with Retry when the notes cannot be loaded', async () => {
    mockMe(headCoach)
    serveClient()
    let calls = 0
    server.use(
      http.get(`${API}/v1/coach/clients/${CLIENT_ID}/notes`, () => {
        calls += 1
        return calls === 1
          ? HttpResponse.json({ error: { code: 'INTERNAL', message: 'x' } }, { status: 500 })
          : HttpResponse.json({ total: 0, notes: [] })
      }),
    )
    const user = userEvent.setup()
    renderApp(at('notes'), auth())
    expect(await screen.findByText('We could not load the notes')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('No notes yet')).toBeInTheDocument()
  })
})
