import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { useApi } from '@/features/auth/auth-context'
import type { ProgramDayItem, ProgramWeek, WorkoutInput } from '@/lib/api'

// Data hooks for the program builder (Programs slice P3, spec section 6). The API checks who may change what.

export type DayPlace = { weekNo: number; dayNo: number } | { date: string }
export type DaysQuery = { week: number } | { from: string; to: string }

const daysKey = (programId: string) => ['program-days', programId] as const

export function useProgramDays(programId: string, query: DaysQuery) {
  const api = useApi()
  const qs = 'week' in query ? `week=${query.week}` : `from=${query.from}&to=${query.to}`
  return useQuery({
    queryKey: [...daysKey(programId), qs] as const,
    queryFn: () => api.get<{ items: ProgramDayItem[] }>(`/v1/coach/programs/${programId}/days?${qs}`),
    placeholderData: keepPreviousData,
  })
}

/** After a change: the days, the program (weeks), the cards (length, days a week). */
function useRefresh(programId: string) {
  const queryClient = useQueryClient()
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: daysKey(programId) }),
      queryClient.invalidateQueries({ queryKey: ['program', programId] }),
      queryClient.invalidateQueries({ queryKey: ['programs'] }),
    ])
}

export type NewDayItem = DayPlace & { position?: number } & (
    { type: 'workout'; content: WorkoutInput } | { type: 'rest'; restNote?: string }
  )

export function useBuilderActions(programId: string) {
  const api = useApi()
  const refresh = useRefresh(programId)
  const base = `/v1/coach/programs/${programId}`
  const done = { onSuccess: refresh }
  return {
    add: useMutation({
      mutationFn: (item: NewDayItem) => api.post<{ item: ProgramDayItem }>(`${base}/days`, item),
      ...done,
    }),
    saveWorkout: useMutation({
      mutationFn: (input: { dayId: string; content: WorkoutInput }) =>
        api.put<{ item: ProgramDayItem }>(`${base}/days/${input.dayId}`, input.content),
      ...done,
    }),
    saveRest: useMutation({
      mutationFn: (input: { dayId: string; restNote: string }) =>
        api.put<{ item: ProgramDayItem }>(`${base}/days/${input.dayId}`, { restNote: input.restNote }),
      ...done,
    }),
    move: useMutation({
      mutationFn: (input: { dayId: string; to: DayPlace & { position?: number } }) =>
        api.post<{ item: ProgramDayItem }>(`${base}/days/${input.dayId}/move`, input.to),
      ...done,
    }),
    copy: useMutation({
      mutationFn: (input: { ids: string[]; to: DayPlace }) =>
        api.post<{ items: ProgramDayItem[] }>(`${base}/days/copy`, input),
      ...done,
    }),
    remove: useMutation({ mutationFn: (dayId: string) => api.del(`${base}/days/${dayId}`), ...done }),
    addWeek: useMutation({
      mutationFn: () => api.post<{ weeks: ProgramWeek[] }>(`${base}/weeks`, {}),
      ...done,
    }),
    renameWeek: useMutation({
      mutationFn: (input: { weekNo: number; name: string | null }) =>
        api.patch<{ weeks: ProgramWeek[] }>(`${base}/weeks/${input.weekNo}`, { name: input.name }),
      ...done,
    }),
    deleteWeek: useMutation({ mutationFn: (weekNo: number) => api.del(`${base}/weeks/${weekNo}`), ...done }),
    copyWeek: useMutation({
      mutationFn: (input: { weekNo: number; toWeek?: number }) =>
        api.post<{ weeks: ProgramWeek[]; toWeek: number; copied: number }>(
          `${base}/weeks/${input.weekNo}/copy`,
          input.toWeek ? { toWeek: input.toWeek } : {},
        ),
      ...done,
    }),
  }
}
