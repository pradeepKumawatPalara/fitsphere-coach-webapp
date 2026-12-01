import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { axe } from 'vitest-axe'

import type { ClientListItem, ClientServices, CoachMember } from '@/lib/api'
import { createFakeAuth } from '@/test/fake-auth'
import { API, headCoach, mockMe, renderApp } from '@/test/render-app'
import { server } from '@/test/server'

const neha: CoachMember = { id: 'm2', userId: 'u2', role: 'coach', status: 'active', displayName: 'Neha Kapoor', email: 'u2@example.test', clientCount: 1 }
const aisha: ClientListItem = {
  userId: 'c1',
  name: 'Aisha Khan',
  goal: 'Fat loss',
  status: 'active',
  startedAt: '2026-10-01T00:00:00.000Z',
  coach: { userId: 'u2', displayName: 'Neha Kapoor', email: 'u2@example.test' },
  tags: [],
  compliance: null,
  needs: [],
}
const auth = () => createFakeAuth({ accessToken: 'token', email: 'head@example.test' })

/** One client, her services, and a save route that records what it is sent. */
function serve(options: { loadFails?: number; saveStatus?: number } = {}) {
  let services: ClientServices = { training: true, nutrition: false, checkins: true, touchpoints: true, autonomy: false }
  let failures = options.loadFails ?? 0
  const saved: Array<Record<string, unknown>> = []
  server.use(
    http.get(`${API}/v1/coach/coaches`, () => HttpResponse.json({ coaches: [neha] })),
    http.get(`${API}/v1/coach/invitations`, () => HttpResponse.json({ invitations: [] })),
    http.get(`${API}/v1/coach/clients`, ({ request }) => {
      const archived = new URL(request.url).searchParams.get('status') === 'archived'
      return HttpResponse.json({ total: 1, clients: [archived ? { ...aisha, status: 'archived' } : aisha] })
    }),
    http.get(`${API}/v1/coach/clients/counts`, () => HttpResponse.json({ active: 1, invited: 0, archived: 1 })),
    http.get(`${API}/v1/coach/clients/overview`, () => HttpResponse.json({ compliance: { both: null, training: null, nutrition: null }, touchpoints: { met: 0, of: 0 }, needs: { overdue: 0, due_soon: 0, no_plan: 0, no_touchpoint: 0 } })),
    http.get(`${API}/v1/coach/tags`, () => HttpResponse.json({ tags: [] })),
    http.get(`${API}/v1/coach/clients/:id/services`, () => {
      if (failures > 0) {
        failures -= 1
        return HttpResponse.json({ error: { code: 'INTERNAL', message: 'x' } }, { status: 500 })
      }
      return HttpResponse.json({ services })
    }),
    http.patch(`${API}/v1/coach/clients/:id/services`, async ({ request }) => {
      const body = (await request.json()) as Partial<ClientServices>
      saved.push(body)
      if (options.saveStatus) return HttpResponse.json({ error: { code: options.saveStatus === 404 ? 'NOT_FOUND' : 'INTERNAL', message: 'x' } }, { status: options.saveStatus })
      services = { ...services, ...body }
      return HttpResponse.json({ services })
    }),
  )
  return saved
}

async function openDialog(options: Parameters<typeof serve>[0] = {}) {
  mockMe(headCoach)
  const saved = serve(options)
  const user = userEvent.setup()
  renderApp('/clients', auth())
  await screen.findByText('Aisha Khan')
  await user.click(screen.getByRole('button', { name: 'More for Aisha' }))
  await user.click(await screen.findByRole('menuitem', { name: /Coaching services/ }))
  const dialog = await screen.findByRole('dialog', { name: 'Coaching services' })
  return { user, saved, dialog }
}

describe('Coaching services dialog', () => {
  it('shows the switches as the server has them', async () => {
    const { dialog } = await openDialog()
    expect(within(dialog).getByText(/Choose what you coach Aisha Khan on/)).toBeInTheDocument()
    expect(await within(dialog).findByRole('switch', { name: 'Training' })).toBeChecked()
    expect(within(dialog).getByRole('switch', { name: 'Nutrition' })).not.toBeChecked()
    expect(within(dialog).getByRole('switch', { name: 'Weekly check-ins' })).toBeChecked()
    expect(within(dialog).getByRole('switch', { name: 'Touchpoints' })).toBeChecked()
    expect(within(dialog).getByRole('switch', { name: 'Client freedom' })).not.toBeChecked()
  })

  it('keeps Save off until something changes, then saves only what changed', async () => {
    const { user, saved, dialog } = await openDialog()
    const save = await within(dialog).findByRole('button', { name: 'Save' })
    expect(save).toBeDisabled()

    await user.click(within(dialog).getByRole('switch', { name: 'Nutrition' }))
    await user.click(within(dialog).getByRole('switch', { name: 'Client freedom' }))
    expect(save).toBeEnabled()
    await user.click(save)

    expect(await screen.findByText('Services updated for Aisha Khan')).toBeInTheDocument()
    expect(saved).toEqual([{ nutrition: true, autonomy: true }])
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('turns Save off again when a change is undone, and sends nothing on Cancel', async () => {
    const { user, saved, dialog } = await openDialog()
    const save = await within(dialog).findByRole('button', { name: 'Save' })
    const touchpoints = within(dialog).getByRole('switch', { name: 'Touchpoints' })
    await user.click(touchpoints)
    expect(save).toBeEnabled()
    await user.click(touchpoints)
    expect(save).toBeDisabled()

    await user.click(touchpoints)
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(saved).toEqual([])

    // opening again shows the saved values, not the discarded draft
    await user.click(screen.getByRole('button', { name: 'More for Aisha' }))
    await user.click(await screen.findByRole('menuitem', { name: /Coaching services/ }))
    expect(await screen.findByRole('switch', { name: 'Touchpoints' })).toBeChecked()
  })

  it('shows what is saved when the dialog is opened again', async () => {
    const { user, dialog } = await openDialog()
    await user.click(await within(dialog).findByRole('switch', { name: 'Training' }))
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    await user.click(screen.getByRole('button', { name: 'More for Aisha' }))
    await user.click(await screen.findByRole('menuitem', { name: /Coaching services/ }))
    expect(await screen.findByRole('switch', { name: 'Training' })).not.toBeChecked()
  })

  it('shows an error with Retry when the services cannot be loaded', async () => {
    const { user, dialog } = await openDialog({ loadFails: 1 })
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('We could not load their services')
    await user.click(within(dialog).getByRole('button', { name: 'Retry' }))
    expect(await within(dialog).findByRole('switch', { name: 'Training' })).toBeChecked()
  })

  it.each([
    [404, 'This client is no longer yours to change.'],
    [500, 'We could not save the changes. Try again.'],
  ])('explains a %s answer when saving and keeps the dialog open', async (status, message) => {
    const { user, dialog } = await openDialog({ saveStatus: status })
    await user.click(await within(dialog).findByRole('switch', { name: 'Training' }))
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(message)
    expect(screen.getByRole('dialog', { name: 'Coaching services' })).toBeInTheDocument()
    expect(within(dialog).getByRole('switch', { name: 'Training' })).not.toBeChecked()
  })

  it('is not offered for an archived client', async () => {
    mockMe(headCoach)
    serve()
    const user = userEvent.setup()
    renderApp('/clients', auth())
    await screen.findByText('Aisha Khan')
    await user.click(screen.getByRole('radio', { name: /Archived/ }))
    await waitFor(() => expect(screen.getByText('Archived', { selector: 'span' })).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'More for Aisha' }))
    expect(await screen.findByRole('menuitem', { name: /Coaching services/ })).toHaveAttribute('aria-disabled', 'true')
  })

  it('has no accessibility violations', async () => {
    const { dialog } = await openDialog()
    await within(dialog).findByRole('switch', { name: 'Training' })
    expect(await axe(dialog)).toHaveNoViolations()
  })
})
