import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'

import { AuthContext } from './auth-context'
import type { AuthService, Session } from './auth-service'

export function AuthProvider({ service, children }: { service: AuthService; children: ReactNode }) {
  const queryClient = useQueryClient()
  const [session, setSession] = useState<Session | null | undefined>(undefined)

  useEffect(() => {
    let active = true
    void service.getSession().then((s) => {
      if (active) setSession(s)
    })
    const stop = service.onChange((s) => {
      if (active) setSession(s)
    })
    return () => {
      active = false
      stop()
    }
  }, [service])

  const getToken = useCallback(async () => (await service.getSession())?.accessToken ?? null, [service])
  const signOut = useCallback(async () => {
    await service.signOut()
    queryClient.clear()
  }, [service, queryClient])

  const value = useMemo(
    () => ({ service, session, getToken, signOut }),
    [service, session, getToken, signOut],
  )
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
