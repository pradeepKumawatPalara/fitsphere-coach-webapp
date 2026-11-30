import type { SupabaseClient } from '@supabase/supabase-js'

import { AuthFlowError, createSupabaseAuthService } from './auth-service'

type AuthError = { code?: string; status?: number; message?: string } | null

/** A stand-in Supabase client whose password sign-in answers with the given error. */
function clientAnswering(error: AuthError) {
  return {
    auth: { signInWithPassword: () => Promise.resolve({ data: {}, error }) },
  } as unknown as SupabaseClient
}

async function failureFor(error: AuthError) {
  try {
    await createSupabaseAuthService(clientAnswering(error)).signIn('a@example.com', 'x')
  } catch (caught) {
    return caught instanceof AuthFlowError ? caught.failure : 'not an AuthFlowError'
  }
  return 'no error'
}

describe('what a failed sign-in is reported as', () => {
  it.each([
    [
      'a wrong email or password',
      { code: 'invalid_credentials', status: 400, message: 'Invalid login credentials' },
      'invalid_credentials',
    ],
    [
      'a wrong password reported only by message (older Supabase)',
      { status: 400, message: 'Invalid login credentials' },
      'invalid_credentials',
    ],
    ['an email not confirmed yet', { code: 'email_not_confirmed', status: 400 }, 'email_not_confirmed'],
    ['too many attempts', { code: 'over_request_rate_limit', status: 429 }, 'rate_limited'],
    ['a rate limit with no code', { status: 429 }, 'rate_limited'],
    ['a server error', { status: 500 }, 'unavailable'],
    ['no connection', { status: 0 }, 'unavailable'],
  ])('%s', async (_name, error, expected) => {
    expect(await failureFor(error)).toBe(expected)
  })

  it('keeps the code and status from the provider for the development panel, and no password', async () => {
    try {
      await createSupabaseAuthService(
        clientAnswering({ code: 'invalid_credentials', status: 400, message: 'Invalid login credentials' }),
      ).signIn('a@example.com', 'secret-password-1')
    } catch (caught) {
      const detail = caught instanceof AuthFlowError ? caught.detail : undefined
      expect(detail).toBe('code=invalid_credentials status=400')
      expect(String(detail)).not.toContain('secret-password-1')
      return
    }
    throw new Error('expected a failure')
  })

  it('does not call an unrecognized error a wrong password', async () => {
    expect(await failureFor({ code: 'some_new_error', status: 400, message: 'Something else' })).toBe(
      'unavailable',
    )
    expect(await failureFor({ status: 401, message: 'Invalid API key' })).toBe('unavailable')
  })
})
