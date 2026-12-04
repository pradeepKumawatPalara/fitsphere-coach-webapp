import { useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'

import { useAuth } from '@/features/auth/auth-context'
import { loadEnv } from '@/lib/env'
import { runThreadStream } from './thread-stream'

/** While a workout's conversation is open, refetches it and the calendar the moment the client's thread changes. */
export function useThreadStream(clientId: string, id: string, enabled = true) {
  const { getToken } = useAuth()
  const qc = useQueryClient()
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    void runThreadStream({
      url: `${loadEnv().VITE_API_BASE_URL.replace(/\/+$/, '')}/v1/coach/clients/${clientId}/thread-events`,
      getToken,
      signal: controller.signal,
      onChange: () => {
        void qc.invalidateQueries({ queryKey: ['calendar-conversation', clientId, id] })
        void qc.invalidateQueries({ queryKey: ['calendar', clientId] })
      },
    })
    return () => controller.abort()
  }, [clientId, id, enabled, getToken, qc])
}
