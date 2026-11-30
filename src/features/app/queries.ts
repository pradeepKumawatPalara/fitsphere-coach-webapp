import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { useApi } from '@/features/auth/auth-context'
import type { CoachClient, CoachMember, Invitation, InviteResult, MyInvitation, NotificationItem, Settings, Summary } from '@/lib/api'

export const keys = {
  summary: ['summary'] as const,
  settings: ['settings'] as const,
  notifications: ['notifications'] as const,
  coaches: ['coaches'] as const,
  invitations: ['invitations'] as const,
  myInvitations: ['my-invitations'] as const,
}

/** The numbers on the menu. Refreshed every minute while the app is open. */
export function useSummary() {
  const api = useApi()
  return useQuery({ queryKey: keys.summary, queryFn: () => api.get<Summary>('/v1/coach/summary'), refetchInterval: 60_000 })
}

export function useSettings() {
  const api = useApi()
  return useQuery({ queryKey: keys.settings, queryFn: () => api.get<Settings>('/v1/coach/settings') })
}

export type SettingsPatch = Partial<Pick<Settings, 'displayName' | 'theme' | 'weightUnit' | 'timeZone'>> & {
  photoUploaded?: true
  removePhoto?: true
}

export function useUpdateSettings() {
  const api = useApi()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (patch: SettingsPatch) => api.patch<Settings>('/v1/coach/settings', patch),
    onSuccess: (settings) => queryClient.setQueryData(keys.settings, settings),
  })
}

export function useNotifications(enabled: boolean) {
  const api = useApi()
  return useQuery({
    queryKey: keys.notifications,
    queryFn: () => api.get<{ notifications: NotificationItem[] }>('/v1/coach/notifications'),
    enabled,
  })
}

export function useMarkNotificationsRead() {
  const api = useApi()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => api.post<{ ok: true }>('/v1/coach/notifications/read-all', {}),
    onSuccess: () =>
      Promise.all([queryClient.invalidateQueries({ queryKey: keys.notifications }), queryClient.invalidateQueries({ queryKey: keys.summary })]),
  })
}

export function useCoaches() {
  const api = useApi()
  return useQuery({ queryKey: keys.coaches, queryFn: () => api.get<{ coaches: CoachMember[] }>('/v1/coach/coaches') })
}

export function useCoachClients(coachUserId: string | null, search = '') {
  const api = useApi()
  const q = search.trim()
  return useQuery({
    queryKey: ['coach-clients', coachUserId, q] as const,
    queryFn: () =>
      api.get<{ total: number; clients: CoachClient[] }>(
        `/v1/coach/coaches/${coachUserId ?? ''}/clients?limit=100${q ? `&q=${encodeURIComponent(q)}` : ''}`,
      ),
    enabled: coachUserId !== null,
  })
}

/** After clients change hands, every list that shows a coach's clients is stale. */
function useRefreshTeam() {
  const queryClient = useQueryClient()
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: keys.coaches }),
      queryClient.invalidateQueries({ queryKey: ['coach-clients'] }),
      queryClient.invalidateQueries({ queryKey: keys.summary }),
    ])
}

export function useMoveClient() {
  const api = useApi()
  const refresh = useRefreshTeam()
  return useMutation({
    mutationFn: (input: { clientUserId: string; toCoachUserId: string }) =>
      api.post<{ ok: true }>(`/v1/coach/clients/${input.clientUserId}/move`, { toCoachUserId: input.toCoachUserId }),
    onSuccess: refresh,
  })
}

export type DeactivateInput = { coachUserId: string } & (
  | { allTo: string }
  | { assignments: Array<{ clientUserId: string; toCoachUserId: string }> }
)

export function useDeactivateCoach() {
  const api = useApi()
  const refresh = useRefreshTeam()
  return useMutation({
    mutationFn: ({ coachUserId, ...body }: DeactivateInput) => api.post<{ ok: true }>(`/v1/coach/coaches/${coachUserId}/deactivate`, body),
    onSuccess: refresh,
  })
}

export function useMakeHeadCoach() {
  const api = useApi()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (coachUserId: string) => api.post<{ ok: true }>(`/v1/coach/coaches/${coachUserId}/make-head`, {}),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['me'] }),
  })
}

export function useInvitations() {
  const api = useApi()
  return useQuery({ queryKey: keys.invitations, queryFn: () => api.get<{ invitations: Invitation[] }>('/v1/coach/invitations') })
}

export type InviteInput = { firstName: string; lastName: string; email: string }

export function useInviteCoach() {
  const api = useApi()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: InviteInput) => api.post<InviteResult>('/v1/coach/invitations', { ...input, role: 'coach' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.invitations }),
  })
}

export function useResendInvitation() {
  const api = useApi()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api.post<InviteResult>(`/v1/coach/invitations/${id}/resend`, {}),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.invitations }),
  })
}

export function useCancelInvitation() {
  const api = useApi()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api.post<{ ok: true }>(`/v1/coach/invitations/${id}/cancel`, {}),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.invitations }),
  })
}

export function useMyInvitations() {
  const api = useApi()
  return useQuery({ queryKey: keys.myInvitations, queryFn: () => api.get<{ invitations: MyInvitation[] }>('/v1/coach/invitations/mine') })
}

export type AcceptInput = { token: string } | { invitationId: string }

/** Joins the team an invitation is for, from the email link (token) or the in-app list (id). */
export function useAcceptInvitation() {
  const api = useApi()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: AcceptInput) => api.post<{ team: { id: string; name: string; role: string } }>('/v1/coach/invitations/accept', input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['me'] }),
  })
}
