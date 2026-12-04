import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { useApi } from '@/features/auth/auth-context'
import type { GymSettings } from '@/lib/api'

// The gym's weekly touchpoint goal and week start (D09.3 slice S2, spec 5.5). Every member reads it; only the
// head coach changes it. A change reaches every number built on the goal, so those lists are refetched.

const KEY = ['gym-settings'] as const

export function useGymSettings() {
  const api = useApi()
  return useQuery({ queryKey: KEY, queryFn: () => api.get<GymSettings>('/v1/coach/gym-settings') })
}

export function useUpdateGymSettings() {
  const api = useApi()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (patch: Partial<GymSettings>) => api.patch<GymSettings>('/v1/coach/gym-settings', patch),
    onSuccess: async (saved) => {
      queryClient.setQueryData(KEY, saved)
      // the touchpoints tile, the "Touchpoints for this week" card and the Clients list all count against the goal
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['client-overview'] }),
        queryClient.invalidateQueries({ queryKey: ['clients'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard-touchpoints'] }),
        queryClient.invalidateQueries({ queryKey: ['client-summary'] }),
      ])
    },
  })
}
