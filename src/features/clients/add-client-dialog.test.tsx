import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { axe } from 'vitest-axe'

import type { CoachMember } from '@/lib/api'
import { createFakeAuth } from '@/test/fake-auth'
import { API, coach, headCoach, mockMe, renderApp } from '@/test/render-app'
import { server } from '@/test/server'

const member = (userId: string, name: string, role: 'head_coach' | 'coach'): CoachMember => ({
  id: `m-${userId}`,
  userId,
  role,
  status: 'active',
  displayName: name,
  email: `${userId}@example.test`,
  clientCount: 0,
})
const team = [member('u1', 'Rahul Mehra', 'head_coach'), member('u2', 'Neha Kapoor', 'coach')]

const auth = (email = 'head@example.test') => createFakeAuth({ accessToken: 'token', email })

type Posted = { body: Record<string, unknown> }

/** An empty gym with the team, and an add-client route that records what it is sent (CW-ADR-033). */
function serve(options: { error?: string } = {}) {
  const posted: Posted[] = []
  let active = 0
  server.use(
    http.get(`${API}/v1/coach/coaches`, () => HttpResponse.json({ coaches: team })),
    http.get(`${API}/v1/coach/invitations`, () => HttpResponse.json({ invitations: [] })),
    http.get(`${API}/v1/coach/clients`, () => HttpResponse.json({ total: 0, clients: [] })),
    http.get(`${API}/v1/coach/clients/counts`, () => HttpResponse.json({ active, invited: 0, archived: 0 })),
    http.get(`${API}/v1/coach/clients/overview`, () =>
      HttpResponse.json({
        compliance: { both: null, training: null, nutrition: null },
        touchpoints: { met: 0, of: 0 },
        needs: { overdue: 0, due_soon: 0, no_plan: 0, no_touchpoint: 0 },
      }),
    ),
    http.get(`${API}/v1/coach/tags`, () => HttpResponse.json({ tags: [] })),
    http.post(`${API}/v1/coach/clients`, async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>
      posted.push({ body })
      if (options.error) {
        const status = options.error === 'ADD_CLIENT_UNAVAILABLE' ? 503 : 409
        return HttpResponse.json({ error: { code: options.error, message: 'x' } }, { status })
      }
      active += 1
      return HttpResponse.json({ client: { userId: 'c-new' } }, { status: 201 })
    }),
  )
  return posted
}

async function openDialog(as: 'head' | 'coach' = 'head', options: Parameters<typeof serve>[0] = {}) {
  mockMe(as === 'head' ? headCoach : coach)
  const posted = serve(options)
  const user = userEvent.setup()
  const view = renderApp('/clients', as === 'head' ? auth() : auth('coach@example.test'))
  await user.click(await screen.findByRole('button', { name: /add client/i }))
  const dialog = await screen.findByRole('dialog', { name: 'Add client' })
  return { user, posted, dialog, ...view }
}

async function fill(
  user: ReturnType<typeof userEvent.setup>,
  dialog: HTMLElement,
  email = 'Pooja@Seed.Fitsphere.test',
) {
  await user.type(within(dialog).getByRole('textbox', { name: 'First name' }), 'Pooja')
  await user.type(within(dialog).getByRole('textbox', { name: 'Last name' }), 'Verma')
  await user.type(within(dialog).getByRole('textbox', { name: 'Email' }), email)
}

/** The dialog's own button; the page has an Add client button of the same name outside it. */
const submit = (dialog: HTMLElement) => within(dialog).getByRole('button', { name: 'Add client' })

describe('Add client dialog', () => {
  it('opens from the Add client button with the five services at the board defaults, and the head coach as the coach', async () => {
    const { dialog } = await openDialog()
    const on = ['Training', 'Nutrition', 'Weekly check-ins', 'Touchpoints']
    for (const name of on) expect(within(dialog).getByRole('switch', { name })).toBeChecked()
    expect(within(dialog).getByRole('switch', { name: 'Client freedom' })).not.toBeChecked()
    const select = await within(dialog).findByRole('combobox', { name: 'Coach' })
    expect(
      within(select)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Rahul Mehra (me)', 'Neha Kapoor'])
    expect(submit(dialog)).toBeInTheDocument()
    expect(within(dialog).getByText(/They are added to your clients now/)).toBeInTheDocument()
    expect(within(dialog).queryByText(/invit/i)).not.toBeInTheDocument()
  })

  it('adds the client with what was chosen and says they are your client now, with no link to share', async () => {
    const { user, posted, dialog } = await openDialog()
    await fill(user, dialog)
    await user.selectOptions(await within(dialog).findByRole('combobox', { name: 'Coach' }), 'u2')
    await user.click(within(dialog).getByRole('switch', { name: 'Nutrition' }))
    await user.click(within(dialog).getByRole('switch', { name: 'Client freedom' }))
    await user.click(submit(dialog))

    const done = await screen.findByRole('dialog', { name: 'Client added' })
    expect(posted).toHaveLength(1)
    expect(posted[0]?.body).toEqual({
      firstName: 'Pooja',
      lastName: 'Verma',
      email: 'pooja@seed.fitsphere.test',
      coachUserId: 'u2',
      services: { training: true, nutrition: false, checkins: true, touchpoints: true, autonomy: true },
    })
    expect(within(done).getByText(/Pooja Verma is now your client/)).toBeInTheDocument()
    expect(
      within(done).getByText(
        /log in to the FitSphere app with pooja@seed\.fitsphere\.test, they will see the details you filled in/,
      ),
    ).toBeInTheDocument()
    expect(within(done).queryByRole('textbox', { name: 'Invitation link' })).not.toBeInTheDocument()
    await user.click(within(done).getByRole('button', { name: 'Done' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('sends no details when none are filled in, and keeps them all optional', async () => {
    const { user, posted, dialog } = await openDialog()
    await fill(user, dialog)
    await user.click(submit(dialog))
    await screen.findByRole('dialog', { name: 'Client added' })
    expect(posted[0]?.body).not.toHaveProperty('details')
  })

  it('offers what the client app stores about a person, in an optional part that is always shown', async () => {
    const { dialog } = await openDialog()
    expect(within(dialog).getByText('More details').closest('details')).toBeNull()
    for (const label of [
      'Goal',
      'Referred by',
      'Time zone',
      'Date of birth',
      'Sex',
      'Height (cm)',
      'Phone',
      'Address line 1',
      'Address line 2',
      'City',
      'State',
      'PIN code',
    ]) {
      expect(within(dialog).getByLabelText(label)).toBeInTheDocument()
    }
    for (const label of [
      'Calories (kcal)',
      'Protein (g)',
      'Carbs (g)',
      'Fat (g)',
      'Fibre (g)',
      'Steps',
      'Water (L)',
      'Workouts a week',
      'Body weight (kg)',
    ]) {
      expect(within(dialog).getByLabelText(label)).toBeInTheDocument()
    }
    expect(within(dialog).getByText(/Everything here is optional/)).toBeInTheDocument()
  })

  it('sends only the details that were filled in, in the shape the API takes', async () => {
    const { user, posted, dialog } = await openDialog()
    await fill(user, dialog)
    await user.selectOptions(within(dialog).getByLabelText('Goal'), 'fat_loss')
    await user.type(within(dialog).getByLabelText('Referred by'), 'Instagram')
    await user.type(within(dialog).getByLabelText('Date of birth'), '1992-04-18')
    await user.selectOptions(within(dialog).getByLabelText('Sex'), 'female')
    await user.type(within(dialog).getByLabelText('Height (cm)'), '165')
    await user.type(within(dialog).getByLabelText('Phone'), '98765 43210')
    await user.type(within(dialog).getByLabelText('Address line 1'), '12 Park Street')
    await user.type(within(dialog).getByLabelText('City'), 'Pune')
    await user.type(within(dialog).getByLabelText('State'), 'Maharashtra')
    await user.type(within(dialog).getByLabelText('PIN code'), '411001')
    await user.type(within(dialog).getByLabelText('Calories (kcal)'), '1800')
    await user.type(within(dialog).getByLabelText('Body weight (kg)'), '62.5')
    await user.click(submit(dialog))
    await screen.findByRole('dialog', { name: 'Client added' })
    expect(posted[0]?.body.details).toEqual({
      goal: 'fat_loss',
      referredBy: 'Instagram',
      profile: {
        dateOfBirth: '1992-04-18',
        sex: 'female',
        heightCm: 165,
        phone: '9876543210',
        address: { line1: '12 Park Street', city: 'Pune', state: 'Maharashtra', pinCode: '411001' },
      },
      targets: { calories: 1800, bodyWeightKg: 62.5 },
    })
  })

  it('opens the optional part and says what is wrong when a detail is not right, and sends nothing', async () => {
    const { user, posted, dialog } = await openDialog()
    await fill(user, dialog)
    // an address needs all of line 1, city, state and PIN; a phone must be an Indian mobile; a height in range
    await user.type(within(dialog).getByLabelText('Address line 1'), '12 Park Street')
    await user.type(within(dialog).getByLabelText('Phone'), '12345')
    await user.type(within(dialog).getByLabelText('Height (cm)'), '20')
    await user.click(submit(dialog))
    expect(
      await within(dialog).findByText('Enter a 10-digit Indian mobile number starting with 6 to 9.'),
    ).toBeInTheDocument()
    expect(within(dialog).getByText('Height must be a whole number from 50 to 300.')).toBeInTheDocument()
    expect(
      within(dialog).getAllByText(
        'Fill the whole address (line 1, city, state and PIN code) or leave it empty.',
      ).length,
    ).toBeGreaterThan(0)
    expect(posted).toHaveLength(0)
  })

  it('takes water in litres and sends millilitres', async () => {
    const { user, posted, dialog } = await openDialog()
    await fill(user, dialog)
    await user.type(within(dialog).getByLabelText('Water (L)'), '2.5')
    await user.click(submit(dialog))
    await screen.findByRole('dialog', { name: 'Client added' })
    expect(posted[0]?.body.details).toEqual({ targets: { water: 2500 } })
  })

  it('does not accept a date of birth under 18', async () => {
    const { user, posted, dialog } = await openDialog()
    await fill(user, dialog)
    const young = new Date(Date.now() - 10 * 365.25 * 86_400_000).toISOString().slice(0, 10)
    await user.type(within(dialog).getByLabelText('Date of birth'), young)
    await user.click(submit(dialog))
    expect(
      await within(dialog).findByText('Enter a date of birth for someone 18 or older.'),
    ).toBeInTheDocument()
    expect(posted).toHaveLength(0)
  })

  it('updates the counts: the new client is active at once, not invited', async () => {
    const { user, dialog } = await openDialog()
    expect(await screen.findByText('0 active · 0 invited · 0 archived')).toBeInTheDocument()
    await fill(user, dialog)
    await user.click(submit(dialog))
    await screen.findByRole('dialog', { name: 'Client added' })
    expect(await screen.findByText('1 active · 0 invited · 0 archived')).toBeInTheDocument()
  })

  it('checks the fields and sends nothing until they are right', async () => {
    const { user, posted, dialog } = await openDialog()
    await user.click(submit(dialog))
    expect(await within(dialog).findByText('Enter a first name.')).toBeInTheDocument()
    expect(within(dialog).getByText('Enter a last name.')).toBeInTheDocument()
    expect(within(dialog).getByText('Enter a valid email address.')).toBeInTheDocument()
    expect(posted).toHaveLength(0)

    // the client app's own name rules (FitSphere D-184): at most 59 characters, letters, spaces and . ' - only
    const first = within(dialog).getByRole('textbox', { name: 'First name' })
    await user.type(first, 'x'.repeat(60))
    await user.click(submit(dialog))
    expect(await within(dialog).findByText('Use at most 59 characters.')).toBeInTheDocument()
    await user.clear(first)
    await user.type(first, 'Riya2')
    await user.click(submit(dialog))
    expect(await within(dialog).findByText("Use letters, spaces and . ' - only.")).toBeInTheDocument()
    expect(posted).toHaveLength(0)
  })

  it.each([
    ['ALREADY_CLIENT', 'That person is already an active client of your team.'],
    [
      'ALREADY_INVITED',
      'An invitation to that email is already pending. Open the Invited list to resend or cancel it.',
    ],
    ['ADD_CLIENT_UNAVAILABLE', 'Adding clients is not switched on yet. Ask whoever runs the system.'],
  ])('explains a %s answer and keeps what was typed', async (code, message) => {
    const { user, dialog } = await openDialog('head', { error: code })
    await fill(user, dialog)
    await user.click(submit(dialog))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(message)
    expect(within(dialog).getByRole('textbox', { name: 'First name' })).toHaveValue('Pooja')
    expect(within(dialog).getByRole('textbox', { name: 'Email' })).toHaveValue('Pooja@Seed.Fitsphere.test')
  })

  it('gives a coach no coach choice, and sends no coach', async () => {
    const { user, posted, dialog } = await openDialog('coach')
    expect(within(dialog).queryByRole('combobox', { name: 'Coach' })).not.toBeInTheDocument()
    await fill(user, dialog)
    await user.click(submit(dialog))
    await screen.findByRole('dialog', { name: 'Client added' })
    expect(posted[0]?.body).not.toHaveProperty('coachUserId')
  })

  it('starts clean every time it is opened', async () => {
    const { user, dialog } = await openDialog()
    await fill(user, dialog)
    await user.click(within(dialog).getByRole('switch', { name: 'Training' }))
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    await user.click(screen.getByRole('button', { name: /add client/i }))
    const again = await screen.findByRole('dialog', { name: 'Add client' })
    expect(within(again).getByRole('textbox', { name: 'First name' })).toHaveValue('')
    expect(within(again).getByRole('switch', { name: 'Training' })).toBeChecked()
  })

  it('gives the focus back to the Add client button when it closes, by Escape or by Cancel', async () => {
    const { user, dialog } = await openDialog()
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.getByRole('button', { name: /add client/i })).toHaveFocus()

    await user.click(screen.getByRole('button', { name: /add client/i }))
    const again = await screen.findByRole('dialog', { name: 'Add client' })
    await user.click(within(again).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.getByRole('button', { name: /add client/i })).toHaveFocus()
    expect(dialog).not.toBeInTheDocument()
  })

  it('has no accessibility violations, in the form or after the client is added', async () => {
    const { user, dialog } = await openDialog()
    expect(await axe(dialog)).toHaveNoViolations()
    await fill(user, dialog)
    await user.click(submit(dialog))
    const done = await screen.findByRole('dialog', { name: 'Client added' })
    expect(await axe(done)).toHaveNoViolations()
  })
})
