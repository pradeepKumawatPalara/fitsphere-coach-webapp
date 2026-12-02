import { createContext, useContext, useMemo } from 'react'

import { apiFetch, type GetToken, type Me } from '@/lib/api'
import type { AuthService, Session } from './auth-service'

export type AuthContextValue = {
  service: AuthService
  /** undefined while the first check runs, null when signed out. */
  session: Session | null | undefined
  getToken: GetToken
  signOut: () => Promise<void>
}

export const AuthContext = createContext<AuthContextValue | null>(null)

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth must be used inside AuthProvider')
  return value
}

export function useApi() {
  const { getToken } = useAuth()
  return useMemo(
    () => ({
      get: <T>(path: string) => apiFetch<T>(getToken, path),
      post: <T>(path: string, body: unknown) => apiFetch<T>(getToken, path, { method: 'POST', body }),
      patch: <T>(path: string, body: unknown) => apiFetch<T>(getToken, path, { method: 'PATCH', body }),
      put: <T>(path: string, body: unknown) => apiFetch<T>(getToken, path, { method: 'PUT', body }),
      /** A delete; `T` when the API answers what it deleted (a task, so Undo can add it back). */
      del: <T = void>(path: string) => apiFetch<T>(getToken, path, { method: 'DELETE' }),
      /** A file the API builds (the CSV export), read as text. */
      text: (path: string) => apiFetch<string>(getToken, path, { as: 'text' }),
    }),
    [getToken],
  )
}

export const meQueryKey = ['me'] as const

export function meQueryOptions(getToken: GetToken) {
  return { queryKey: meQueryKey, queryFn: () => apiFetch<Me>(getToken, '/v1/coach/me') }
}
