import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { useApi } from '@/features/auth/auth-context'
import type { AdminGymDetail, AdminGymList, GymDetailsInput, InviteResult, OnboardResult, PersonInput } from '@/lib/api'

// The FitSphere admin's Gyms page (CW-ADR-052). Every call goes to /v1/coach/admin/*, which only the admin may use.

export type GymFilters = {
  q: string
  status: 'all' | 'active' | 'pending' | 'expired' | 'none'
  since: 'any' | '7' | '30'
  sort: 'new' | 'name' | 'clients'
}

export const DEFAULT_GYM_FILTERS: GymFilters = { q: '', status: 'all', since: 'any', sort: 'new' }

export const gymKeys = {
  all: ['admin-gyms'] as const,
  list: (filters: GymFilters, limit: number) => ['admin-gyms', 'list', filters, limit] as const,
  detail: (gymId: string) => ['admin-gyms', 'detail', gymId] as const,
}

const base = '/v1/coach/admin/gyms'

function listUrl(filters: GymFilters, limit: number) {
  const params = new URLSearchParams({ status: filters.status, since: filters.since, sort: filters.sort, limit: String(limit), offset: '0' })
  if (filters.q.trim()) params.set('q', filters.q.trim())
  return `${base}?${params.toString()}`
}

/** The gyms matching the filters, the first `limit` of them ("Show more" raises the limit). */
export function useAdminGyms(filters: GymFilters, limit: number) {
  const api = useApi()
  return useQuery({
    queryKey: gymKeys.list(filters, limit),
    queryFn: () => api.get<AdminGymList>(listUrl(filters, limit)),
    placeholderData: keepPreviousData,
  })
}

export function useAdminGym(gymId: string | undefined) {
  const api = useApi()
  return useQuery({
    queryKey: gymKeys.detail(gymId ?? ''),
    queryFn: () => api.get<AdminGymDetail>(`${base}/${gymId ?? ''}`),
    enabled: Boolean(gymId),
  })
}

/** Whether another gym already has this name: a warning only, duplicates are allowed. */
export function useGymNameTaken() {
  const api = useApi()
  return (name: string, exceptId?: string) => {
    const params = new URLSearchParams({ name })
    if (exceptId) params.set('exceptId', exceptId)
    return api.get<{ taken: boolean }>(`${base}/name-check?${params.toString()}`)
  }
}

function useInvalidateGyms() {
  const queryClient = useQueryClient()
  return () => queryClient.invalidateQueries({ queryKey: gymKeys.all })
}

export function useOnboardGym() {
  const api = useApi()
  const invalidate = useInvalidateGyms()
  return useMutation({
    mutationFn: (input: { requestKey: string; gym: GymDetailsInput; headCoach?: PersonInput }) => api.post<OnboardResult>(base, input),
    onSuccess: () => invalidate(),
  })
}

export function useUpdateGym(gymId: string) {
  const api = useApi()
  const invalidate = useInvalidateGyms()
  return useMutation({
    mutationFn: (patch: Partial<Record<keyof GymDetailsInput, string | null>>) => api.patch<{ ok: true }>(`${base}/${gymId}`, patch),
    onSuccess: () => invalidate(),
  })
}

export function useAdminInvite(gymId: string) {
  const api = useApi()
  const invalidate = useInvalidateGyms()
  return useMutation({
    mutationFn: (input: PersonInput & { role: 'head_coach' | 'coach' }) => api.post<InviteResult>(`${base}/${gymId}/invitations`, input),
    onSuccess: () => invalidate(),
  })
}

/** Takes the gym with each call: the Gyms table resends from any row, not only the open gym. */
export function useAdminResendInvite() {
  const api = useApi()
  const invalidate = useInvalidateGyms()
  return useMutation({
    mutationFn: ({ gymId, invitationId }: { gymId: string; invitationId: string }) =>
      api.post<InviteResult>(`${base}/${gymId}/invitations/${invitationId}/resend`, {}),
    onSuccess: () => invalidate(),
  })
}

export function useAdminCancelInvite(gymId: string) {
  const api = useApi()
  const invalidate = useInvalidateGyms()
  return useMutation({
    mutationFn: (invitationId: string) => api.post<{ ok: true }>(`${base}/${gymId}/invitations/${invitationId}/cancel`, {}),
    onSuccess: () => invalidate(),
  })
}

export function usePromoteCoach(gymId: string) {
  const api = useApi()
  const invalidate = useInvalidateGyms()
  return useMutation({
    mutationFn: (userId: string) => api.post<{ ok: true }>(`${base}/${gymId}/head-coach`, { userId }),
    onSuccess: () => invalidate(),
  })
}

export function useRemoveCoach(gymId: string) {
  const api = useApi()
  const invalidate = useInvalidateGyms()
  return useMutation({
    mutationFn: (userId: string) => api.post<{ ok: true }>(`${base}/${gymId}/coaches/${userId}/remove`, {}),
    onSuccess: () => invalidate(),
  })
}
