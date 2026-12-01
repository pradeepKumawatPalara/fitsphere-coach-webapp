import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'

import { useApi } from '@/features/auth/auth-context'
import type {
  ProgramAssignableClient,
  ProgramClient,
  ProgramDetail,
  ProgramLevel,
  ProgramListPage,
  ProgramSettings,
  ProgramType,
} from '@/lib/api'

// Data hooks for the Programs page (D08.3, CW-ADR-036). Who may see or change a program is decided by the API:
// the head coach every program, a coach their own and the head coach's (editing their own only).

export const PROGRAMS_PAGE_SIZE = 24

export type ProgramFilters = {
  search: string
  type: ProgramType | 'all'
  level: Exclude<ProgramLevel, 'all'> | 'any'
  templates: boolean
}

export const DEFAULT_PROGRAM_FILTERS: ProgramFilters = {
  search: '',
  type: 'all',
  level: 'any',
  templates: false,
}

export function usePrograms(filters: ProgramFilters) {
  const api = useApi()
  const search = filters.search.trim()
  return useInfiniteQuery({
    queryKey: ['programs', search, filters.type, filters.level, filters.templates] as const,
    initialPageParam: 0,
    queryFn: ({ pageParam }) => {
      const qs = new URLSearchParams({ limit: String(PROGRAMS_PAGE_SIZE), offset: String(pageParam) })
      if (search) qs.set('q', search)
      if (filters.type !== 'all') qs.set('type', filters.type)
      if (filters.level !== 'any') qs.set('level', filters.level)
      if (filters.templates) qs.set('templates', 'true')
      return api.get<ProgramListPage>(`/v1/coach/programs?${qs.toString()}`)
    },
    getNextPageParam: (last, all) => {
      const loaded = all.reduce((sum, page) => sum + page.programs.length, 0)
      return loaded < last.total && last.programs.length > 0 ? loaded : undefined
    },
    placeholderData: keepPreviousData,
  })
}

export function useProgram(id: string) {
  const api = useApi()
  return useQuery({
    queryKey: ['program', id] as const,
    queryFn: () => api.get<{ program: ProgramDetail }>(`/v1/coach/programs/${id}`),
  })
}

/** After any change the list, the program and the menu count are stale. */
function useRefreshPrograms() {
  const queryClient = useQueryClient()
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['programs'] }),
      queryClient.invalidateQueries({ queryKey: ['program'] }),
      queryClient.invalidateQueries({ queryKey: ['summary'] }),
    ])
}

export type NewProgram = { name: string; description?: string; type: ProgramType; level: ProgramLevel }
export type ProgramChange = Partial<{
  name: string
  description: string | null
  level: ProgramLevel
  syncToClients: boolean
}> &
  Partial<ProgramSettings>

export function useCreateProgram() {
  const api = useApi()
  const refresh = useRefreshPrograms()
  return useMutation({
    mutationFn: (input: NewProgram) => api.post<{ program: ProgramDetail }>('/v1/coach/programs', input),
    onSuccess: refresh,
  })
}

export function useUpdateProgram() {
  const api = useApi()
  const refresh = useRefreshPrograms()
  return useMutation({
    mutationFn: (input: { id: string; change: ProgramChange }) =>
      api.patch<{ program: ProgramDetail }>(`/v1/coach/programs/${input.id}`, input.change),
    onSuccess: refresh,
  })
}

/** "Use a copy" of a template, or "Duplicate" of a gym program. The copy belongs to the caller. */
export function useCopyProgram() {
  const api = useApi()
  const refresh = useRefreshPrograms()
  return useMutation({
    mutationFn: (id: string) => api.post<{ program: ProgramDetail }>(`/v1/coach/programs/${id}/copy`, {}),
    onSuccess: refresh,
  })
}

// ---- assigning (P4) ----

export function useAssignable(
  programId: string,
  params: { q: string; coach: string | null; from: string },
  enabled: boolean,
) {
  const api = useApi()
  return useQuery({
    queryKey: ['program-assignable', programId, params.q.trim(), params.coach, params.from] as const,
    queryFn: () => {
      const qs = new URLSearchParams({ from: params.from })
      if (params.q.trim()) qs.set('q', params.q.trim())
      if (params.coach) qs.set('coach', params.coach)
      return api.get<{ clients: ProgramAssignableClient[] }>(
        `/v1/coach/programs/${programId}/assignable?${qs.toString()}`,
      )
    },
    enabled,
    placeholderData: keepPreviousData,
  })
}

export function useProgramClients(programId: string, enabled = true) {
  const api = useApi()
  return useQuery({
    queryKey: ['program-clients', programId] as const,
    queryFn: () => api.get<{ clients: ProgramClient[] }>(`/v1/coach/programs/${programId}/clients`),
    enabled,
  })
}

function useRefreshAssignments(programId: string) {
  const queryClient = useQueryClient()
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['program-clients', programId] }),
      queryClient.invalidateQueries({ queryKey: ['program-assignable', programId] }),
      queryClient.invalidateQueries({ queryKey: ['program', programId] }),
      queryClient.invalidateQueries({ queryKey: ['programs'] }),
    ])
}

export type AssignInput = {
  clientIds: string[]
  startDate: string
  startFromDay?: number
  onConflict: 'replace' | 'keep'
}

export function useAssignProgram(programId: string) {
  const api = useApi()
  const refresh = useRefreshAssignments(programId)
  return useMutation({
    mutationFn: (input: AssignInput) =>
      api.post<{ assigned: number }>(`/v1/coach/programs/${programId}/assign`, input),
    onSuccess: refresh,
  })
}

export function useRemoveFromProgram(programId: string) {
  const api = useApi()
  const refresh = useRefreshAssignments(programId)
  return useMutation({
    mutationFn: (trainingId: string) =>
      api.post<void>(`/v1/coach/programs/${programId}/clients/${trainingId}/remove`, {}),
    onSuccess: refresh,
  })
}

export function usePublishChanges(programId: string) {
  const api = useApi()
  const refresh = useRefreshAssignments(programId)
  return useMutation({
    mutationFn: () =>
      api.post<{ clients: number; updated: number }>(`/v1/coach/programs/${programId}/publish-changes`, {}),
    onSuccess: refresh,
  })
}

export function useArchiveProgram() {
  const api = useApi()
  const refresh = useRefreshPrograms()
  return useMutation({
    mutationFn: (id: string) => api.post<void>(`/v1/coach/programs/${id}/archive`, {}),
    onSuccess: refresh,
  })
}

export function useRestoreProgram() {
  const api = useApi()
  const refresh = useRefreshPrograms()
  return useMutation({
    mutationFn: (id: string) => api.post<void>(`/v1/coach/programs/${id}/restore`, {}),
    onSuccess: refresh,
  })
}
