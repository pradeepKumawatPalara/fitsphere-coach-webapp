import { keepPreviousData, useQuery } from '@tanstack/react-query'

import { useApi } from '@/features/auth/auth-context'
import type { ExerciseSearch } from '@/lib/api'

// The exercise picker's search (spec 5.2). The API does the close match; the browser only sends what was typed.
export function useExerciseSearch(params: { q: string; equipment: string | null; pattern: string | null }) {
  const api = useApi()
  const q = params.q.trim()
  const enabled = q !== '' || params.equipment !== null || params.pattern !== null
  return useQuery({
    queryKey: ['exercise-search', q, params.equipment, params.pattern] as const,
    queryFn: () => {
      const qs = new URLSearchParams({ limit: '20' })
      if (q) qs.set('q', q)
      if (params.equipment) qs.set('equipment', params.equipment)
      if (params.pattern) qs.set('pattern', params.pattern)
      return api.get<ExerciseSearch>(`/v1/coach/exercises?${qs.toString()}`)
    },
    enabled,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  })
}
