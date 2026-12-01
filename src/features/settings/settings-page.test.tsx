import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { vi } from 'vitest'
import { axe } from 'vitest-axe'

import { AuthFlowError } from '@/features/auth/auth-service'
import type { Settings } from '@/lib/api'
import { createFakeAuth } from '@/test/fake-auth'
import { API, defaultSettings, headCoach, mockMe, renderApp } from '@/test/render-app'
import { server } from '@/test/server'

vi.mock('./resize-image', () => ({ resizeToJpeg: () => Promise.resolve(new Blob(['jpeg'], { type: 'image/jpeg' })) }))

const signedIn = () => createFakeAuth({ accessToken: 'token', email: 'head@example.test' })

/** A settings endpoint that remembers what was saved, and records each request. */
function mockSettings(initial: Partial<Settings> = {}) {
  let state: Settings = { ...defaultSettings, ...initial }
  const patches: Array<Record<string, unknown>> = []
  server.use(
    http.get(`${API}/v1/coach/settings`, () => HttpResponse.json(state)),
    http.patch(`${API}/v1/coach/settings`, async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>
      patches.push(body)
      if (body.photoUploaded) state = { ...state, photoUrl: 'https://storage.test/get/avatar.jpg' }
      else if (body.removePhoto) state = { ...state, photoUrl: null }
      else state = { ...state, ...body }
      return HttpResponse.json(state)
    }),
  )
  return patches
}

async function openSettings(initial: Partial<Settings> = {}) {
  mockMe(headCoach)
  const patches = mockSettings(initial)
  const auth = signedIn()
  const view = renderApp('/settings', auth)
  await screen.findByRole('heading', { name: 'Settings' })
  await screen.findByRole('region', { name: 'Profile' })
  return { patches, auth, ...view }
}

const goTo = (user: ReturnType<typeof userEvent.setup>, section: string) =>
  user.click(within(screen.getByRole('navigation', { name: 'Settings sections' })).getByRole('button', { name: section }))
const saveBar = () => screen.queryByRole('region', { name: 'Unsaved changes' })

describe('the settings page', () => {
  it('lists the six sections of the design and opens on Profile', async () => {
    await openSettings()
    const menu = screen.getByRole('navigation', { name: 'Settings sections' })
    for (const label of ['Profile', 'Gym', 'Notifications', 'Billing', 'Security', 'Appearance']) {
      expect(within(menu).getByRole('button', { name: label })).toBeInTheDocument()
    }
    expect(within(menu).getByRole('button', { name: 'Profile' })).toHaveAttribute('aria-current', 'page')
  })

  it('says which sections are not available yet instead of showing controls that do not save', async () => {
    await openSettings()
    const user = userEvent.setup()
    for (const section of ['Gym', 'Notifications', 'Billing']) {
      await goTo(user, section)
      expect(within(screen.getByRole('region', { name: section })).getByText('Coming soon.')).toBeInTheDocument()
    }
    expect(saveBar()).not.toBeInTheDocument()
  })
})

describe('profile', () => {
  it('shows the email and role, and saves a new name from the unsaved-changes bar', async () => {
    const { patches } = await openSettings()
    const user = userEvent.setup()
    const profile = screen.getByRole('region', { name: 'Profile' })
    expect(within(profile).getByText(/head@example\.test/)).toBeInTheDocument()
    expect(within(profile).getByText('Head coach')).toBeInTheDocument()
    expect(saveBar()).not.toBeInTheDocument()

    await user.type(screen.getByLabelText('Name'), '  Rahul Mehra ')
    expect(saveBar()).toHaveTextContent('You have unsaved changes')
    expect(patches).toHaveLength(0)

    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(patches).toEqual([{ displayName: 'Rahul Mehra' }]))
    expect(await screen.findByText('Settings saved')).toBeInTheDocument()
    await waitFor(() => expect(saveBar()).not.toBeInTheDocument())
  })

  it('needs a name before saving', async () => {
    const { patches } = await openSettings({ displayName: 'Rahul Mehra' })
    const user = userEvent.setup()
    await user.clear(screen.getByLabelText('Name'))
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText('Enter your name.')).toBeInTheDocument()
    expect(patches).toHaveLength(0)
  })

  it('puts everything back with Discard', async () => {
    const { patches } = await openSettings({ displayName: 'Rahul Mehra', weightUnit: 'kg' })
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Name'), ' Jr')
    await user.click(screen.getByLabelText('Pounds (lb)'))
    expect(saveBar()).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Discard' }))
    expect(saveBar()).not.toBeInTheDocument()
    expect(screen.getByLabelText('Name')).toHaveValue('Rahul Mehra')
    expect(screen.getByLabelText('Kilograms (kg)')).toBeChecked()
    expect(patches).toHaveLength(0)
  })

  it('sends a chosen photo straight to storage with a signed link, then saves it', async () => {
    let put: { type: string | null } | null = null
    server.use(
      http.post(`${API}/v1/coach/settings/photo-upload`, async ({ request }) => {
        expect(await request.json()).toEqual({ contentType: 'image/jpeg', sizeBytes: 4 })
        return HttpResponse.json({ uploadUrl: 'https://storage.test/put/avatar.jpg' })
      }),
      http.put('https://storage.test/put/avatar.jpg', ({ request }) => {
        put = { type: request.headers.get('content-type') }
        return new HttpResponse(null, { status: 200 })
      }),
    )
    const { patches } = await openSettings()
    const user = userEvent.setup()
    await user.upload(screen.getByLabelText('Choose a photo'), new File(['x'], 'me.png', { type: 'image/png' }))
    await waitFor(() => expect(patches).toContainEqual({ photoUploaded: true }))
    expect(put).toEqual({ type: 'image/jpeg' })
    expect(await screen.findByText('Photo saved')).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'Remove' })).toBeInTheDocument()
    // a photo does not wait for the bar
    expect(saveBar()).not.toBeInTheDocument()
  })

  it('says so when photo upload is not set up', async () => {
    server.use(http.post(`${API}/v1/coach/settings/photo-upload`, () => HttpResponse.json({ error: { code: 'STORAGE_UNAVAILABLE', message: 'x' } }, { status: 503 })))
    await openSettings()
    await userEvent.setup().upload(screen.getByLabelText('Choose a photo'), new File(['x'], 'me.png', { type: 'image/png' }))
    expect(await screen.findByText('Photo upload is not set up yet.')).toBeInTheDocument()
  })
})

describe('preferences', () => {
  it('saves the weight unit and the time zone together, in one request', async () => {
    const { patches } = await openSettings()
    const user = userEvent.setup()
    await user.click(screen.getByLabelText('Pounds (lb)'))
    await user.selectOptions(screen.getByLabelText('Time zone'), 'Europe/London')
    expect(patches).toHaveLength(0)
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(patches).toEqual([{ weightUnit: 'lb', timeZone: 'Europe/London' }]))
  })

  it('saves the theme only when Save changes is pressed, then applies it and keeps it for next time', async () => {
    const { patches } = await openSettings()
    const user = userEvent.setup()
    await goTo(user, 'Appearance')
    await user.click(screen.getByLabelText('Dark'))
    expect(patches).toHaveLength(0)
    expect(document.documentElement).not.toHaveClass('dark')

    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(patches).toContainEqual({ theme: 'dark' }))
    await waitFor(() => expect(document.documentElement).toHaveClass('dark'))
    expect(localStorage.getItem('fs-theme')).toBe('dark')

    await user.click(screen.getByLabelText('Light'))
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(document.documentElement).not.toHaveClass('dark'))
  })

  it('offers Match my device as a third theme', async () => {
    await openSettings()
    const user = userEvent.setup()
    await goTo(user, 'Appearance')
    expect(screen.getByLabelText('Match my device')).toBeChecked()
  })

  it('shows what was saved earlier', async () => {
    const user = userEvent.setup()
    await openSettings({ theme: 'light', weightUnit: 'lb', timeZone: 'Asia/Dubai', displayName: 'Rahul Mehra' })
    expect(screen.getByLabelText('Pounds (lb)')).toBeChecked()
    expect(screen.getByLabelText('Time zone')).toHaveValue('Asia/Dubai')
    expect(screen.getByLabelText('Name')).toHaveValue('Rahul Mehra')
    await goTo(user, 'Appearance')
    expect(screen.getByLabelText('Light')).toBeChecked()
  })

  it('says so when the changes could not be saved, and keeps them', async () => {
    await openSettings()
    server.use(http.patch(`${API}/v1/coach/settings`, () => new HttpResponse(null, { status: 500 })))
    const user = userEvent.setup()
    await user.click(screen.getByLabelText('Pounds (lb)'))
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText('We could not save your changes. Try again.')).toBeInTheDocument()
    expect(saveBar()).toBeInTheDocument()
    expect(screen.getByLabelText('Pounds (lb)')).toBeChecked()
  })
})

describe('security', () => {
  async function fill(current: string, next: string, confirm = next) {
    const user = userEvent.setup()
    await goTo(user, 'Security')
    const section = screen.getByRole('region', { name: 'Security' })
    await user.type(within(section).getByLabelText('Current password'), current)
    await user.type(within(section).getByLabelText('New password'), next)
    await user.type(within(section).getByLabelText('Confirm new password'), confirm)
    await user.click(within(section).getByRole('button', { name: 'Change password' }))
    return section
  }

  it('changes the password after checking the current one', async () => {
    const { auth } = await openSettings()
    await fill('old-password-1', 'a-brand-new-pass-7')
    expect(await screen.findByText('Password changed')).toBeInTheDocument()
    expect(auth.changePassword).toHaveBeenCalledWith('old-password-1', 'a-brand-new-pass-7')
  })

  it('tells the person when the current password is wrong', async () => {
    const { auth } = await openSettings()
    auth.changePassword.mockRejectedValueOnce(new AuthFlowError('invalid_credentials'))
    const section = await fill('wrong-password', 'a-brand-new-pass-7')
    expect(await within(section).findByRole('alert')).toHaveTextContent('Your current password is not right.')
  })

  it('blocks a weak new password before asking the server', async () => {
    const { auth } = await openSettings()
    await fill('old-password-1', 'weak')
    expect(await screen.findByText('Use at least 10 characters.')).toBeInTheDocument()
    expect(auth.changePassword).not.toHaveBeenCalled()
  })

  it('says when the two new passwords differ, and does not send them', async () => {
    const { auth } = await openSettings()
    await fill('old-password-1', 'a-brand-new-pass-7', 'a-brand-new-pass-8')
    expect(await screen.findByText("The new passwords don't match yet.")).toBeInTheDocument()
    expect(auth.changePassword).not.toHaveBeenCalled()
  })
})

describe('loading and errors', () => {
  it('offers Retry when settings cannot be loaded', async () => {
    mockMe(headCoach)
    server.use(http.get(`${API}/v1/coach/settings`, () => new HttpResponse(null, { status: 500 })))
    renderApp('/settings', signedIn())
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })

  it('has no accessibility violations on any open section, or with the bar showing', async () => {
    const user = userEvent.setup()
    const { container } = await openSettings()
    await user.click(screen.getByLabelText('Pounds (lb)'))
    expect(saveBar()).toBeInTheDocument()
    expect(await axe(container)).toHaveNoViolations()
    for (const section of ['Gym', 'Security', 'Appearance']) {
      await goTo(user, section)
      expect(await axe(container)).toHaveNoViolations()
    }
  })
})
