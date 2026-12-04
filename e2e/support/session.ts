import type { Page } from '@playwright/test'

import { FakeApi, type FakeOptions } from './fake-api'

// Signing in for the browser tests. The app keeps the session in the browser's storage (Supabase's own
// key); a session put there before the page loads is a signed-in person, with no network call. The Supabase
// address is never contacted: any request to it is answered here.

const SUPABASE = 'https://project.supabase.test'
/** Supabase's storage key: "sb-" and the first part of the project address, then "-auth-token". */
const STORAGE_KEY = 'sb-project-auth-token'

const base64url = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')

/** A token shaped like a JWT (header.payload.signature). Nothing here checks the signature: the API is a stand-in. */
function token(email: string): string {
  return `${base64url({ alg: 'ES256', typ: 'JWT' })}.${base64url({ sub: 'u1', email, role: 'authenticated', exp: 4_102_444_800 })}.e2e`
}

export function sessionFor(email: string) {
  return {
    access_token: token(email),
    token_type: 'bearer',
    expires_in: 3600 * 24 * 365,
    expires_at: 4_102_444_800, // year 2100: the app never tries to refresh it
    refresh_token: 'e2e-refresh',
    user: { id: 'u1', aud: 'authenticated', role: 'authenticated', email, app_metadata: {}, user_metadata: {}, created_at: '2026-10-01T00:00:00Z' },
  }
}

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,PUT,DELETE,OPTIONS' }

/** Answers the sign-in service. `signIn: 'wrong'` is a wrong password. Every call is recorded. */
export async function stubSupabase(page: Page, options: { signIn?: 'ok' | 'wrong'; email?: string } = {}) {
  const calls: string[] = []
  await page.route(`${SUPABASE}/**`, async (route) => {
    const request = route.request()
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    const url = new URL(request.url())
    calls.push(`${request.method()} ${url.pathname}${url.search}`)
    if (url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'password') {
      if (options.signIn === 'wrong') {
        return route.fulfill({ status: 400, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify({ code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' }) })
      }
      return route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(sessionFor(options.email ?? 'head@example.test')) })
    }
    return route.fulfill({ status: 404, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify({ msg: 'not handled by the test' }) })
  })
  return calls
}

/** Puts a signed-in session in the browser before the page loads. */
export async function signInAs(page: Page, email = 'head@example.test') {
  await page.addInitScript(
    ({ key, session }) => {
      window.localStorage.setItem(key, JSON.stringify(session))
    },
    { key: STORAGE_KEY, session: sessionFor(email) },
  )
}

/** A signed-in head coach (or coach) with the stand-in API in place. Returns the stand-in, to read calls and data. */
export async function openAs(page: Page, options: FakeOptions = {}): Promise<FakeApi> {
  // "Today" in the browser is fixed to the same moment as in the API tests (Fri 27 Nov 2026, 10:30 in Kolkata),
  // so ages such as "sent 2 days ago" do not depend on the day the tests run.
  await page.clock.setFixedTime(new Date('2026-11-27T05:00:00Z'))
  const api = new FakeApi(options)
  await api.attach(page)
  await stubSupabase(page)
  await signInAs(page, options.admin ? 'admin@fitsphere.test' : options.role === 'coach' ? 'coach@example.test' : 'head@example.test')
  return api
}
