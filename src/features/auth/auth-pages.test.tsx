import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { axe } from 'vitest-axe'

import { createFakeAuth } from '@/test/fake-auth'
import { API, headCoach, mockMe, noTeam, renderApp } from '@/test/render-app'
import { server } from '@/test/server'
import { AuthFlowError } from './auth-service'
import { rememberAgeConfirmed } from './pending-signup'

const heading = (name: string) => screen.findByRole('heading', { name })

describe('sign up', () => {
  it('blocks a sign-up without the 18+ box', async () => {
    const auth = createFakeAuth()
    renderApp('/signup', auth)
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Work email'), 'coach@example.com')
    await user.type(screen.getByLabelText('Full name'), 'Rahul Mehra')
    await user.type(screen.getByLabelText('Gym or business name'), 'Iron Gym')
    await user.type(screen.getByLabelText('Password'), 'longenough1')
    await user.click(screen.getByLabelText(/terms of use/i))
    await user.click(screen.getByRole('button', { name: 'Create account and set up gym' }))
    expect(await screen.findByText('Confirm that you are 18 or older.')).toBeInTheDocument()
    expect(auth.signUp).not.toHaveBeenCalled()
  })

  it('blocks a weak password', async () => {
    const auth = createFakeAuth()
    renderApp('/signup', auth)
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Work email'), 'coach@example.com')
    await user.type(screen.getByLabelText('Full name'), 'Rahul Mehra')
    await user.type(screen.getByLabelText('Gym or business name'), 'Iron Gym')
    await user.type(screen.getByLabelText('Password'), 'short1')
    await user.click(screen.getByLabelText(/18 years old/i))
    await user.click(screen.getByLabelText(/terms of use/i))
    await user.click(screen.getByRole('button', { name: 'Create account and set up gym' }))
    expect(await screen.findByText('Use at least 10 characters.')).toBeInTheDocument()
    expect(auth.signUp).not.toHaveBeenCalled()
  })

  it('signs up and asks for the emailed code', async () => {
    const auth = createFakeAuth()
    renderApp('/signup', auth)
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Work email'), 'Coach@Example.com')
    await user.type(screen.getByLabelText('Full name'), 'Rahul Mehra')
    await user.type(screen.getByLabelText('Gym or business name'), 'Iron Gym')
    await user.type(screen.getByLabelText('Password'), 'longenough1')
    await user.click(screen.getByLabelText(/18 years old/i))
    await user.click(screen.getByLabelText(/terms of use/i))
    await user.click(screen.getByRole('button', { name: 'Create account and set up gym' }))
    expect(await heading('Check your email')).toBeInTheDocument()
    expect(auth.signUp).toHaveBeenCalledWith('coach@example.com', 'longenough1')
  })

  it('has no accessibility violations', async () => {
    const { container } = renderApp('/signup', createFakeAuth())
    await heading('Create your account')
    expect(await axe(container)).toHaveNoViolations()
  })
})

describe('sign-in screen (design 00)', () => {
  it('switches between Sign in and Create account with the tabs', async () => {
    renderApp('/login', createFakeAuth())
    const user = userEvent.setup()
    expect(await screen.findByRole('tab', { name: 'Sign in' })).toHaveAttribute('aria-selected', 'true')
    await user.click(screen.getByRole('tab', { name: 'Create account' }))
    expect(await heading('Create your account')).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Create account' })).toHaveAttribute('aria-selected', 'true')
    await user.click(screen.getByRole('tab', { name: 'Sign in' }))
    expect(await heading('Welcome back')).toBeInTheDocument()
  })

  it('links to the forgot-password view and back', async () => {
    renderApp('/login', createFakeAuth())
    const user = userEvent.setup()
    await user.click(await screen.findByRole('link', { name: 'Forgot password?' }))
    expect(await heading('Reset your password')).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: /Back to sign in/ }))
    expect(await heading('Welcome back')).toBeInTheDocument()
  })

  it('shows the sign-in link and keep-signed-in options as not available yet', async () => {
    renderApp('/login', createFakeAuth())
    expect(await screen.findByRole('button', { name: /Email me a sign-in link/ })).toBeDisabled()
    expect(screen.getByRole('checkbox', { name: /Keep me signed in/ })).toBeDisabled()
  })

  it('asks for a gym name as head coach, and as coach has no invite code but a note about the invitation link', async () => {
    const auth = createFakeAuth()
    renderApp('/signup', auth)
    const user = userEvent.setup()
    expect(await screen.findByLabelText('Gym or business name')).toBeInTheDocument()
    await user.click(screen.getByRole('radio', { name: /^Coach/ }))
    expect(screen.queryByLabelText('Invite code')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Gym or business name')).not.toBeInTheDocument()
    expect(screen.getByText(/Use the email address your head coach sent the invitation to/)).toBeInTheDocument()
    await user.type(screen.getByLabelText('Full name'), 'Rahul Mehra')
    await user.type(screen.getByLabelText('Work email'), 'coach@example.com')
    await user.type(screen.getByLabelText('Password'), 'longenough1')
    await user.click(screen.getByLabelText(/18 years old/i))
    await user.click(screen.getByLabelText(/terms of use/i))
    await user.click(screen.getByRole('button', { name: 'Join my gym' }))
    await waitFor(() => expect(auth.signUp).toHaveBeenCalledWith('coach@example.com', 'longenough1'))
  })

  it('requires the gym name as head coach', async () => {
    const auth = createFakeAuth()
    renderApp('/signup', auth)
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Full name'), 'Rahul Mehra')
    await user.type(screen.getByLabelText('Work email'), 'coach@example.com')
    await user.type(screen.getByLabelText('Password'), 'longenough1')
    await user.click(screen.getByLabelText(/18 years old/i))
    await user.click(screen.getByLabelText(/terms of use/i))
    await user.click(screen.getByRole('button', { name: 'Create account and set up gym' }))
    expect(await screen.findByText(/Enter your gym or business name/)).toBeInTheDocument()
    expect(auth.signUp).not.toHaveBeenCalled()
  })

  it('shows the password rules as they are met', async () => {
    renderApp('/signup', createFakeAuth())
    const user = userEvent.setup()
    const rules = await screen.findByRole('list', { name: 'Password rules' })
    expect(rules).toHaveTextContent('10+ characters (not met yet)')
    await user.type(screen.getByLabelText('Password'), 'longenough1')
    expect(rules).toHaveTextContent('10+ characters (met)')
    expect(rules).toHaveTextContent('A number (met)')
    expect(rules).toHaveTextContent('A letter (met)')
  })
})

describe('check your email', () => {
  it('offers to send the link again', async () => {
    const auth = createFakeAuth()
    renderApp('/check-email?email=coach%40example.com', auth)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Send the link again' }))
    expect(auth.resendSignupEmail).toHaveBeenCalledWith('coach@example.com')
    expect(await screen.findByRole('status')).toHaveTextContent('We sent the link again')
  })

  it('says so when the link cannot be sent again', async () => {
    const auth = createFakeAuth()
    auth.resendSignupEmail.mockRejectedValueOnce(new AuthFlowError('unavailable'))
    renderApp('/check-email?email=coach%40example.com', auth)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Send the link again' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('could not send it again')
  })
})

describe('confirmation link', () => {
  it("creates the account with the person's own token, then asks them to name their team", async () => {
    rememberAgeConfirmed()
    let seen: { authorization: string | null; body: unknown } | null = null
    server.use(
      http.post(`${API}/v1/coach/account`, async ({ request }) => {
        seen = { authorization: request.headers.get('authorization'), body: await request.json() }
        return HttpResponse.json({ created: true }, { status: 201 })
      }),
    )
    mockMe(noTeam)
    const auth = createFakeAuth()
    renderApp('/verified?code=one-time-code', auth)
    expect(await heading('Name your team')).toBeInTheDocument()
    expect(auth.completeLink).toHaveBeenCalledTimes(1)
    expect(auth.completeLink).toHaveBeenCalledWith('one-time-code')
    expect(seen).toEqual({
      authorization: 'Bearer token-after-link',
      body: { ageConfirmed: true, ageConfirmationTextVersion: '2026-10-27' },
    })
  })

  it('asks for the 18+ confirmation again when it was not remembered', async () => {
    sessionStorage.clear()
    renderApp('/verified?code=one-time-code', createFakeAuth())
    expect(await heading('One more step')).toBeInTheDocument()
  })

  it('explains a link that did not work and offers a way forward', async () => {
    const auth = createFakeAuth()
    auth.completeLink.mockRejectedValueOnce(new AuthFlowError('invalid_link'))
    renderApp('/verified?code=used-already', auth)
    expect(await heading('This link did not work')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Log in' })).toBeInTheDocument()
  })

  it('treats a visit with no code as a link that did not work', async () => {
    const auth = createFakeAuth()
    renderApp('/verified', auth)
    expect(await heading('This link did not work')).toBeInTheDocument()
    expect(auth.completeLink).not.toHaveBeenCalled()
  })
})

describe('log in', () => {
  it('gives the same neutral message for a wrong password', async () => {
    const auth = createFakeAuth()
    auth.signIn.mockRejectedValueOnce(new AuthFlowError('invalid_credentials'))
    renderApp('/login', auth)
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Email'), 'coach@example.com')
    await user.type(screen.getByLabelText('Password'), 'wrong-password-1')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('That email and password do not match')
    expect(alert).not.toHaveTextContent(/no account|not registered|does not exist/i)
  })

  it('logs in and opens the dashboard', async () => {
    mockMe(headCoach)
    renderApp('/login', createFakeAuth())
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Email'), 'head@example.test')
    await user.type(screen.getByLabelText('Password'), 'longenough1')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await heading('Needs attention')).toBeInTheDocument()
  })

  it('points an unconfirmed email to the page that resends the link', async () => {
    const auth = createFakeAuth()
    auth.signIn.mockRejectedValueOnce(new AuthFlowError('email_not_confirmed'))
    renderApp('/login', auth)
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Email'), 'coach@example.com')
    await user.type(screen.getByLabelText('Password'), 'longenough1')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByRole('link', { name: 'Send the link again' })).toBeInTheDocument()
  })

  it('says to wait when there were too many attempts, not that the password is wrong', async () => {
    const auth = createFakeAuth()
    auth.signIn.mockRejectedValueOnce(new AuthFlowError('rate_limited'))
    renderApp('/login', auth)
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Email'), 'coach@example.com')
    await user.type(screen.getByLabelText('Password'), 'longenough1')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Too many attempts')
    expect(alert).not.toHaveTextContent('do not match')
  })

  it('shows, while developing, what came back and what was typed, but never the password', async () => {
    const auth = createFakeAuth()
    auth.signIn.mockRejectedValueOnce(
      new AuthFlowError('invalid_credentials', 'code=invalid_credentials status=400'),
    )
    renderApp('/login', auth)
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Email'), 'Unatisharma@AppBayTech.com')
    await user.type(screen.getByLabelText('Password'), 'kQH2gUNrwvqdhcpZ')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    const note = await screen.findByRole('note')
    expect(note).toHaveTextContent('code=invalid_credentials status=400')
    expect(note).toHaveTextContent('email as typed: "unatisharma@appbaytech.com"')
    expect(note).toHaveTextContent('password length: 16')
    expect(note).not.toHaveTextContent('kQH2gUNrwvqdhcpZ')
  })

  it('lets the person see the password they typed, and hide it again', async () => {
    renderApp('/login', createFakeAuth())
    const user = userEvent.setup()
    const field = await screen.findByLabelText('Password')
    await user.type(field, 'kQH2gUNrwvqdhcpZ')
    expect(field).toHaveAttribute('type', 'password')
    const show = screen.getByRole('button', { name: 'Show password' })
    expect(show).toHaveAttribute('aria-pressed', 'false')
    await user.click(show)
    expect(field).toHaveAttribute('type', 'text')
    expect(field).toHaveValue('kQH2gUNrwvqdhcpZ')
    const hide = screen.getByRole('button', { name: 'Hide password' })
    expect(hide).toHaveAttribute('aria-pressed', 'true')
    await user.click(hide)
    expect(field).toHaveAttribute('type', 'password')
  })

  it('says so when sign-in is unavailable', async () => {
    const auth = createFakeAuth()
    auth.signIn.mockRejectedValueOnce(new AuthFlowError('unavailable'))
    renderApp('/login', auth)
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Email'), 'coach@example.com')
    await user.type(screen.getByLabelText('Password'), 'longenough1')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('could not log you in right now')
  })

  it('has no accessibility violations', async () => {
    const { container } = renderApp('/login', createFakeAuth())
    await heading('Welcome back')
    expect(await axe(container)).toHaveNoViolations()
  })
})

describe('forgot and reset password', () => {
  it('sends a link and shows a message that does not reveal whether the account exists', async () => {
    const auth = createFakeAuth()
    renderApp('/forgot', auth)
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Email'), 'anyone@example.com')
    await user.click(screen.getByRole('button', { name: 'Send reset link' }))
    expect(await screen.findByRole('status')).toHaveTextContent('If that email has an account')
    expect(auth.requestPasswordReset).toHaveBeenCalledWith('anyone@example.com')
  })

  it('opens the reset link, sets a new password, then returns to log in', async () => {
    const auth = createFakeAuth()
    renderApp('/reset?code=one-time-code', auth)
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('New password'), 'a-brand-new-pass-7')
    await user.click(screen.getByRole('button', { name: 'Change password' }))
    expect(await screen.findByText('Your password was changed. Log in with the new one.')).toBeInTheDocument()
    expect(auth.completeLink).toHaveBeenCalledWith('one-time-code')
    expect(auth.setNewPassword).toHaveBeenCalledWith('a-brand-new-pass-7')
  })

  it('blocks a weak new password', async () => {
    const auth = createFakeAuth()
    renderApp('/reset?code=one-time-code', auth)
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('New password'), 'weak')
    await user.click(screen.getByRole('button', { name: 'Change password' }))
    expect(await screen.findByText('Use at least 10 characters.')).toBeInTheDocument()
    expect(auth.setNewPassword).not.toHaveBeenCalled()
  })

  it('explains a reset link that expired and offers a new one', async () => {
    const auth = createFakeAuth()
    auth.completeLink.mockRejectedValueOnce(new AuthFlowError('invalid_link'))
    renderApp('/reset?code=expired', auth)
    expect(await heading('This link did not work')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Send a new link' })).toBeInTheDocument()
  })

  it('shows a clear message when the new password is refused as too weak by the server', async () => {
    const auth = createFakeAuth()
    auth.setNewPassword.mockRejectedValueOnce(new AuthFlowError('weak_password'))
    renderApp('/reset?code=one-time-code', auth)
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('New password'), 'passwordpassword1')
    await user.click(screen.getByRole('button', { name: 'Change password' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('too easy to guess')
  })
})

describe('name your team', () => {
  it('creates the team and opens the dashboard as head coach', async () => {
    let created = false
    // the menu summary and settings the dashboard loads (a new team has no clients yet)
    mockMe(noTeam)
    server.use(
      http.get(`${API}/v1/coach/me`, () => HttpResponse.json(created ? headCoach : noTeam)),
      http.post(`${API}/v1/coach/team`, async ({ request }) => {
        expect(await request.json()).toEqual({ name: 'Iron Gym' })
        created = true
        return HttpResponse.json(
          { team: { id: 'g1', name: 'Iron Gym', role: 'head_coach' } },
          { status: 201 },
        )
      }),
    )
    renderApp('/welcome', createFakeAuth({ accessToken: 't', email: 'head@example.test' }))
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Team name'), '  Iron Gym ')
    await user.click(screen.getByRole('button', { name: 'Create team' }))
    expect(await screen.findByRole('heading', { name: "Let's set up Iron Gym" })).toBeInTheDocument()
  })

  it('keeps the team and the head coach role after a page refresh', async () => {
    // The role lives on the server (coach.gym_members), read again through GET /v1/coach/me on every load.
    let created = false
    mockMe(noTeam)
    server.use(
      http.get(`${API}/v1/coach/me`, () => HttpResponse.json(created ? headCoach : noTeam)),
      http.post(`${API}/v1/coach/team`, () => {
        created = true
        return HttpResponse.json({ team: { id: 'g1', name: 'Iron Gym', role: 'head_coach' } }, { status: 201 })
      }),
    )
    const auth = createFakeAuth({ accessToken: 't', email: 'head@example.test' })
    const first = renderApp('/welcome', auth)
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Team name'), 'Iron Gym')
    await user.click(screen.getByRole('button', { name: 'Create team' }))
    expect(await heading("Let's set up Iron Gym")).toBeInTheDocument()
    first.unmount()

    // A refresh: new router, empty query cache, same signed-in session.
    renderApp('/dashboard', auth)
    expect(await heading("Let's set up Iron Gym")).toBeInTheDocument()
    expect(screen.getByText("You're the head coach")).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /^Coaches/ })).toBeInTheDocument()
  })

  it('requires a team name', async () => {
    mockMe(noTeam)
    renderApp('/welcome', createFakeAuth({ accessToken: 't', email: 'new@example.test' }))
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Create team' }))
    expect(await screen.findByText('Enter a name for your team.')).toBeInTheDocument()
  })

  it('sends someone who already has a team to the dashboard', async () => {
    mockMe(headCoach)
    renderApp('/welcome', createFakeAuth({ accessToken: 't', email: 'head@example.test' }))
    await waitFor(async () =>
      expect(await screen.findByRole('heading', { name: 'Needs attention' })).toBeInTheDocument(),
    )
  })
})

describe('one more step (signed in, no FitSphere account yet)', () => {
  async function submitSetup() {
    const user = userEvent.setup()
    await user.click(await screen.findByLabelText(/18 years old/i))
    await user.click(screen.getByLabelText(/terms of use/i))
    await user.click(screen.getByRole('button', { name: 'Continue' }))
  }
  const openSetup = () =>
    renderApp('/setup', createFakeAuth({ accessToken: 'token', email: 'new@example.test' }))

  it('says when the server cannot be reached at all', async () => {
    server.use(http.post(`${API}/v1/coach/account`, () => HttpResponse.error()))
    openSetup()
    await submitSetup()
    expect(await screen.findByRole('alert')).toHaveTextContent('We could not reach the server')
  })

  it('gives the general message when the server answers with an error', async () => {
    server.use(
      http.post(`${API}/v1/coach/account`, () =>
        HttpResponse.json({ error: { code: 'SERVICE_UNAVAILABLE', message: 'x' } }, { status: 503 }),
      ),
    )
    openSetup()
    await submitSetup()
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'We could not finish setting up your account. Try again.',
    )
  })

  it('asks to confirm the email first', async () => {
    server.use(
      http.post(`${API}/v1/coach/account`, () =>
        HttpResponse.json({ error: { code: 'EMAIL_NOT_VERIFIED', message: 'x' } }, { status: 403 }),
      ),
    )
    openSetup()
    await submitSetup()
    expect(await screen.findByRole('alert')).toHaveTextContent('Confirm your email address first')
  })

  it('creates the account and moves on to naming a team', async () => {
    let created = false
    server.use(
      http.get(`${API}/v1/coach/me`, () =>
        created
          ? HttpResponse.json(noTeam)
          : HttpResponse.json({ error: { code: 'ACCOUNT_SETUP_REQUIRED', message: 'x' } }, { status: 409 }),
      ),
      http.post(`${API}/v1/coach/account`, () => {
        created = true
        return HttpResponse.json({ created: true }, { status: 201 })
      }),
      http.get(`${API}/v1/coach/invitations/mine`, () => HttpResponse.json({ invitations: [] })),
    )
    openSetup()
    await submitSetup()
    expect(await heading('Name your team')).toBeInTheDocument()
  })
})
