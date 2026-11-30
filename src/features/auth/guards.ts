import { redirect } from '@tanstack/react-router'

import { ApiRequestError, type Me } from '@/lib/api'
import type { RouterContext } from '@/router-context'
import { meQueryOptions } from './auth-context'

/** Sends a signed-out visitor to the log-in page. Returns the session otherwise. */
export async function requireSession(context: RouterContext) {
  const session = await context.auth.getSession()
  if (!session) throw redirect({ to: '/login' })
  return session
}

/** The signed-in person's account and team. A person with no account goes to account setup. */
export async function loadMe(context: RouterContext): Promise<Me> {
  const getToken = async () => (await context.auth.getSession())?.accessToken ?? null
  try {
    // query() reuses a fresh answer but refetches one that was invalidated, for example right
    // after the person created their team.
    return await context.queryClient.query({ ...meQueryOptions(getToken), staleTime: 30_000 })
  } catch (error) {
    if (error instanceof ApiRequestError && error.code === 'ACCOUNT_SETUP_REQUIRED')
      throw redirect({ to: '/setup' })
    if (error instanceof ApiRequestError && error.code === 'AUTH_REQUIRED') throw redirect({ to: '/login' })
    throw error
  }
}

/** Keeps signed-in people off the sign-in pages. */
export async function redirectIfSignedIn(context: RouterContext) {
  if (await context.auth.getSession()) throw redirect({ to: '/dashboard' })
}
