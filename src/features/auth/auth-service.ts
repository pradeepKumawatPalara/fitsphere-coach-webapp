import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { loadEnv } from '@/lib/env'

// The only file that talks to Supabase Auth from the browser (CW-ADR-004, CW-ADR-022): sign-in and
// session only, never data. Swapping the provider means swapping this file.
//
// Email works as it does in the client app: the shared Supabase email templates send a LINK, and
// the link brings the person back to this app with a one-time `code` (PKCE flow). We never change
// those templates, because the client app uses the same ones.

export type AuthFailure =
  | 'invalid_credentials'
  | 'email_not_confirmed'
  | 'invalid_link'
  | 'weak_password'
  | 'rate_limited'
  | 'unavailable'

export class AuthFlowError extends Error {
  readonly failure: AuthFailure
  /** What the provider answered, as "code=... status=...". Shown only while developing; never has a password. */
  readonly detail: string | undefined

  constructor(failure: AuthFailure, detail?: string) {
    super(failure)
    this.failure = failure
    this.detail = detail
  }
}

export type Session = { accessToken: string; email: string }

export type AuthService = {
  getSession(): Promise<Session | null>
  /** Calls back on sign-in, sign-out and token refresh. Returns a function that stops listening. */
  onChange(listener: (session: Session | null) => void): () => void
  /** Sends the confirmation link. It returns to /verified in this app. */
  signUp(email: string, password: string): Promise<void>
  resendSignupEmail(email: string): Promise<void>
  /** Finishes a link: swaps the one-time code from the link for a signed-in session. */
  completeLink(code: string): Promise<void>
  signIn(email: string, password: string): Promise<void>
  /** Sends the reset link. It returns to /reset in this app. */
  requestPasswordReset(email: string): Promise<void>
  /** Changes the password of the signed-in person after checking the current one. */
  changePassword(currentPassword: string, newPassword: string): Promise<void>
  /** Checks the signed-in person's password without changing anything (used before a hand-over). */
  confirmPassword(password: string): Promise<void>
  /** Sets a new password for the session a reset link created, then signs out. */
  setNewPassword(newPassword: string): Promise<void>
  signOut(): Promise<void>
}

type SupabaseError = { code?: string; status?: number; message?: string } | null

function classify(error: SupabaseError, fallback: AuthFailure): AuthFlowError {
  const failure = classifyFailure(error, fallback)
  return new AuthFlowError(
    failure,
    error ? `code=${error.code ?? 'none'} status=${error.status ?? 'none'}` : undefined,
  )
}

function classifyFailure(error: SupabaseError, fallback: AuthFailure): AuthFailure {
  if (!error) return fallback
  if (error.code === 'email_not_confirmed') return 'email_not_confirmed'
  // Supabase answers a wrong email or password with this code (older versions: only this message).
  if (error.code === 'invalid_credentials' || /invalid login credentials/i.test(error.message ?? ''))
    return 'invalid_credentials'
  if (error.status === 429 || error.code === 'over_request_rate_limit') return 'rate_limited'
  if (error.code === 'weak_password') return 'weak_password'
  if (error.status === 0 || (error.status !== undefined && error.status >= 500)) return 'unavailable'
  return fallback
}

function toSession(
  raw: { access_token: string; user: { email?: string | undefined } } | null,
): Session | null {
  return raw ? { accessToken: raw.access_token, email: raw.user.email ?? '' } : null
}

export function createSupabaseAuthService(client?: SupabaseClient): AuthService {
  let supabase = client
  const sb = () => {
    if (!supabase) {
      const env = loadEnv()
      supabase = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_PUBLISHABLE_KEY, {
        auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
      })
    }
    return supabase
  }
  // Where the emailed links bring the person back to. These addresses must be in Supabase's list
  // of allowed redirect URLs (Authentication > URL Configuration), or Supabase uses its Site URL.
  const back = (path: string) => `${window.location.origin}${path}`

  return {
    async getSession() {
      const { data } = await sb().auth.getSession()
      return toSession(data.session)
    },
    onChange(listener) {
      const { data } = sb().auth.onAuthStateChange((_event, session) => listener(toSession(session)))
      return () => data.subscription.unsubscribe()
    },
    async signUp(email, password) {
      const { error } = await sb().auth.signUp({
        email,
        password,
        options: { emailRedirectTo: back('/verified') },
      })
      if (error) throw classify(error, 'unavailable')
    },
    async resendSignupEmail(email) {
      const { error } = await sb().auth.resend({
        type: 'signup',
        email,
        options: { emailRedirectTo: back('/verified') },
      })
      if (error) throw classify(error, 'unavailable')
    },
    async completeLink(code) {
      const { error } = await sb().auth.exchangeCodeForSession(code)
      if (error) throw classify(error, 'invalid_link')
    },
    async signIn(email, password) {
      const { error } = await sb().auth.signInWithPassword({ email, password })
      if (error) {
        // While developing, say why in the browser console: the code and status only, never the
        // email or password. (Open it with F12.)
        if (import.meta.env.DEV)
          console.warn(`Sign-in failed: code=${error.code ?? 'none'} status=${error.status ?? 'none'}`)
        // An unrecognized error is not a wrong password, so it must not be reported as one.
        throw classify(error, 'unavailable')
      }
    },
    async requestPasswordReset(email) {
      // The answer is the same whether or not the address has an account (no account probing).
      await sb()
        .auth.resetPasswordForEmail(email, { redirectTo: back('/reset') })
        .catch(() => undefined)
    },
    async changePassword(currentPassword, newPassword) {
      const { data } = await sb().auth.getSession()
      const email = data.session?.user.email
      if (!email) throw new AuthFlowError('invalid_credentials')
      // Checking the current password first means a borrowed, unlocked browser cannot change it.
      const check = await sb().auth.signInWithPassword({ email, password: currentPassword })
      if (check.error) throw classify(check.error, 'invalid_credentials')
      const { error } = await sb().auth.updateUser({ password: newPassword })
      if (error) throw classify(error, 'unavailable')
    },
    async confirmPassword(password) {
      const { data } = await sb().auth.getSession()
      const email = data.session?.user.email
      if (!email) throw new AuthFlowError('invalid_credentials')
      const check = await sb().auth.signInWithPassword({ email, password })
      if (check.error) throw classify(check.error, 'invalid_credentials')
    },
    async setNewPassword(newPassword) {
      const { error } = await sb().auth.updateUser({ password: newPassword })
      if (error) throw classify(error, 'unavailable')
      await sb().auth.signOut()
    },
    async signOut() {
      await sb().auth.signOut()
    },
  }
}
