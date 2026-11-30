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
  return { patches, auth, ...view }
}

describe('profile', () => {
  it('shows the email and saves a new name', async () => {
    const { patches } = await openSettings()
    const user = userEvent.setup()
    expect(within(screen.getByRole('region', { name: 'Profile' })).getByText(/head@example\.test/)).toBeInTheDocument()
    await user.type(screen.getByLabelText('Name'), '  Rahul Mehra ')
    await user.click(screen.getByRole('button', { name: 'Save name' }))
    await waitFor(() => expect(patches).toContainEqual({ displayName: 'Rahul Mehra' }))
    expect(await screen.findByText('Name saved')).toBeInTheDocument()
  })

  it('needs a name before saving', async () => {
    const { patches } = await openSettings()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Save name' }))
    expect(await screen.findByText('Enter your name.')).toBeInTheDocument()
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
  })

  it('says so when photo upload is not set up', async () => {
    server.use(http.post(`${API}/v1/coach/settings/photo-upload`, () => HttpResponse.json({ error: { code: 'STORAGE_UNAVAILABLE', message: 'x' } }, { status: 503 })))
    await openSettings()
    await userEvent.setup().upload(screen.getByLabelText('Choose a photo'), new File(['x'], 'me.png', { type: 'image/png' }))
    expect(await screen.findByText('Photo upload is not set up yet.')).toBeInTheDocument()
  })
})

describe('preferences', () => {
  it('saves the theme, applies it at once, and keeps it for next time', async () => {
    const { patches } = await openSettings()
    const user = userEvent.setup()
    await user.click(screen.getByLabelText('Dark'))
    await waitFor(() => expect(patches).toContainEqual({ theme: 'dark' }))
    await waitFor(() => expect(document.documentElement).toHaveClass('dark'))
    expect(localStorage.getItem('fs-theme')).toBe('dark')
    await user.click(screen.getByLabelText('Light'))
    await waitFor(() => expect(document.documentElement).not.toHaveClass('dark'))
  })

  it('saves the weight unit and the time zone', async () => {
    const { patches } = await openSettings()
    const user = userEvent.setup()
    await user.click(screen.getByLabelText('Pounds (lb)'))
    await waitFor(() => expect(patches).toContainEqual({ weightUnit: 'lb' }))
    await user.selectOptions(screen.getByLabelText('Time zone'), 'Europe/London')
    await waitFor(() => expect(patches).toContainEqual({ timeZone: 'Europe/London' }))
  })

  it('shows what was saved earlier', async () => {
    await openSettings({ theme: 'light', weightUnit: 'lb', timeZone: 'Asia/Dubai', displayName: 'Rahul Mehra' })
    expect(screen.getByLabelText('Light')).toBeChecked()
    expect(screen.getByLabelText('Pounds (lb)')).toBeChecked()
    expect(screen.getByLabelText('Time zone')).toHaveValue('Asia/Dubai')
    expect(screen.getByLabelText('Name')).toHaveValue('Rahul Mehra')
  })

  it('says so when a setting could not be saved', async () => {
    await openSettings()
    server.use(http.patch(`${API}/v1/coach/settings`, () => new HttpResponse(null, { status: 500 })))
    await userEvent.setup().click(screen.getByLabelText('Pounds (lb)'))
    expect(await screen.findByText('We could not save that. Try again.')).toBeInTheDocument()
  })
})

describe('password', () => {
  async function fill(current: string, next: string) {
    const user = userEvent.setup()
    const section = screen.getByRole('region', { name: 'Password' })
    await user.type(within(section).getByLabelText('Current password'), current)
    await user.type(within(section).getByLabelText('New password'), next)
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
})

describe('loading and errors', () => {
  it('offers Retry when settings cannot be loaded', async () => {
    mockMe(headCoach)
    server.use(http.get(`${API}/v1/coach/settings`, () => new HttpResponse(null, { status: 500 })))
    renderApp('/settings', signedIn())
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })

  it('has no accessibility violations', async () => {
    const { container } = await openSettings()
    expect(await axe(container)).toHaveNoViolations()
  })
})
