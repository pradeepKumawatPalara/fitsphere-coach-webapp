import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { useApi } from '@/features/auth/auth-context'
import type {
  AlertKey,
  AssignableClient,
  ClientCounts,
  ClientInviteResult,
  ClientListPage,
  ClientOverview,
  ClientServices,
  ClientTag,
  CoachClient,
  CoachesOverview,
  CoachInvitedClient,
  CoachList,
  DashboardAlertsPage,
  TouchpointClientsPage,
  Invitation,
  InviteResult,
  MyInvitation,
  NotificationItem,
  Settings,
  Summary,
} from '@/lib/api'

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
  return useQuery({
    queryKey: keys.summary,
    queryFn: () => api.get<Summary>('/v1/coach/summary'),
    refetchInterval: 60_000,
  })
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
      Promise.all([
        queryClient.invalidateQueries({ queryKey: keys.notifications }),
        queryClient.invalidateQueries({ queryKey: keys.summary }),
      ]),
  })
}

/**
 * The team. Head coach only: pass `enabled: false` for a coach, whose request the API refuses.
 * `status: 'deactivated'` lists the coaches who left (the Coaches page filter); the default is the active team.
 */
export function useCoaches({ enabled = true, status = 'active' }: { enabled?: boolean; status?: 'active' | 'deactivated' } = {}) {
  const api = useApi()
  return useQuery({
    // the deactivated list sits under the same prefix, so invalidating the team refreshes both
    queryKey: status === 'active' ? keys.coaches : [...keys.coaches, status],
    queryFn: () => api.get<CoachList>(status === 'active' ? '/v1/coach/coaches' : `/v1/coach/coaches?status=${status}`),
    enabled,
  })
}

/** The Coaches page numbers: each coach's average Training and Nutrition over 30 days. Head coach only. */
export function useCoachesOverview({ enabled = true }: { enabled?: boolean } = {}) {
  const api = useApi()
  return useQuery({
    // under the team prefix, so a move, assign or deactivate refreshes the averages too
    queryKey: [...keys.coaches, 'overview'] as const,
    queryFn: () => api.get<CoachesOverview>('/v1/coach/coaches/overview'),
    enabled,
  })
}

/** One coach's clients. Without `page` it asks for up to 100 (used by the move / deactivate pop-ups). */
export function useCoachClients(
  coachUserId: string | null,
  search = '',
  page: { limit: number; offset: number } = { limit: 100, offset: 0 },
) {
  const api = useApi()
  const q = search.trim()
  return useQuery({
    queryKey: ['coach-clients', coachUserId, q, page.limit, page.offset] as const,
    queryFn: () =>
      api.get<{ total: number; clients: CoachClient[] }>(
        `/v1/coach/coaches/${coachUserId ?? ''}/clients?limit=${page.limit}&offset=${page.offset}${q ? `&q=${encodeURIComponent(q)}` : ''}`,
      ),
    enabled: coachUserId !== null,
  })
}

/** The clients this coach has invited who have not accepted yet (the "Invited" section under a coach). */
export function useCoachInvitedClients(coachUserId: string, search = '') {
  const api = useApi()
  const q = search.trim()
  return useQuery({
    queryKey: ['coach-clients', 'invited', coachUserId, q] as const,
    queryFn: () => api.get<{ total: number; clients: CoachInvitedClient[] }>(`/v1/coach/coaches/${coachUserId}/invited-clients${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  })
}

/** The gym's active clients this coach does not have yet (the "Assign client" pick list). */
export function useAssignableClients(coachUserId: string | null, search = '', page: { limit: number; offset: number }) {
  const api = useApi()
  const q = search.trim()
  return useQuery({
    queryKey: ['coach-clients', 'assignable', coachUserId, q, page.limit, page.offset] as const,
    queryFn: () =>
      api.get<{ total: number; clients: AssignableClient[] }>(
        `/v1/coach/coaches/${coachUserId ?? ''}/assignable-clients?limit=${page.limit}&offset=${page.offset}${q ? `&q=${encodeURIComponent(q)}` : ''}`,
      ),
    enabled: coachUserId !== null,
  })
}

export function useAssignClient() {
  const api = useApi()
  const refresh = useRefreshTeam()
  return useMutation({
    mutationFn: (input: { coachUserId: string; clientUserId: string }) =>
      api.post<{ ok: true }>(`/v1/coach/coaches/${input.coachUserId}/clients`, { clientUserId: input.clientUserId }),
    onSuccess: refresh,
  })
}

/** After clients change hands, every list that shows a coach's clients is stale. */
function useRefreshTeam() {
  const queryClient = useQueryClient()
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: keys.coaches }),
      queryClient.invalidateQueries({ queryKey: ['coach-clients'] }),
      queryClient.invalidateQueries({ queryKey: ['clients'] }),
      queryClient.invalidateQueries({ queryKey: ['client-counts'] }),
      queryClient.invalidateQueries({ queryKey: ['client-overview'] }),
      queryClient.invalidateQueries({ queryKey: ['dashboard-alerts'] }),
      queryClient.invalidateQueries({ queryKey: keys.summary }),
    ])
}

export function useMoveClient() {
  const api = useApi()
  const refresh = useRefreshTeam()
  return useMutation({
    mutationFn: (input: { clientUserId: string; toCoachUserId: string }) =>
      api.post<{ ok: true }>(`/v1/coach/clients/${input.clientUserId}/move`, {
        toCoachUserId: input.toCoachUserId,
      }),
    onSuccess: refresh,
  })
}

export type DeactivateInput = { coachUserId: string } & (
  { allTo: string } | { assignments: Array<{ clientUserId: string; toCoachUserId: string }> }
)

export function useDeactivateCoach() {
  const api = useApi()
  const refresh = useRefreshTeam()
  return useMutation({
    mutationFn: ({ coachUserId, ...body }: DeactivateInput) =>
      api.post<{ ok: true }>(`/v1/coach/coaches/${coachUserId}/deactivate`, body),
    onSuccess: refresh,
  })
}

export function useMakeHeadCoach() {
  const api = useApi()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (coachUserId: string) =>
      api.post<{ ok: true }>(`/v1/coach/coaches/${coachUserId}/make-head`, {}),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['me'] }),
  })
}

export function useInvitations() {
  const api = useApi()
  return useQuery({
    queryKey: keys.invitations,
    queryFn: () => api.get<{ invitations: Invitation[] }>('/v1/coach/invitations'),
  })
}

export type InviteInput = { firstName: string; lastName: string; email: string }

export function useInviteCoach() {
  const api = useApi()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: InviteInput) =>
      api.post<InviteResult>('/v1/coach/invitations', { ...input, role: 'coach' }),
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
  return useQuery({
    queryKey: keys.myInvitations,
    queryFn: () => api.get<{ invitations: MyInvitation[] }>('/v1/coach/invitations/mine'),
  })
}

export type AcceptInput = { token: string } | { invitationId: string }

/** Joins the team an invitation is for, from the email link (token) or the in-app list (id). */
export function useAcceptInvitation() {
  const api = useApi()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: AcceptInput) =>
      api.post<{ team: { id: string; name: string; role: string } }>('/v1/coach/invitations/accept', input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['me'] }),
  })
}

export type ClientsParams = {
  search: string
  status: 'active' | 'archived' | 'invited'
  coaches: string[]
  tags: string[]
  /** Keep clients that have any of these needs (training overdue, due soon, no plan, no touchpoint). */
  needs?: string[]
  /** urgent (default of the page), name or newest. */
  sort?: 'urgent' | 'name' | 'newest'
  enabled?: boolean
}

/** Clients page by page (9 each). The next page is fetched with `fetchNextPage` when the list reaches its end. */
export function useClients(params: ClientsParams, pageSize = 9) {
  const api = useApi()
  const search = params.search.trim()
  return useInfiniteQuery({
    queryKey: ['clients', search, params.status, params.coaches, params.tags, params.needs ?? [], params.sort ?? 'name', pageSize] as const,
    initialPageParam: 0,
    queryFn: ({ pageParam }) => {
      const qs = new URLSearchParams({ limit: String(pageSize), offset: String(pageParam), status: params.status })
      if (search) qs.set('q', search)
      if (params.coaches.length > 0) qs.set('coaches', params.coaches.join(','))
      if (params.tags.length > 0) qs.set('tags', params.tags.join(','))
      if (params.needs && params.needs.length > 0) qs.set('needs', params.needs.join(','))
      if (params.sort) qs.set('sort', params.sort)
      return api.get<ClientListPage>(`/v1/coach/clients?${qs.toString()}`)
    },
    getNextPageParam: (last, all) => {
      const loaded = all.reduce((sum, page) => sum + page.clients.length, 0)
      return loaded < last.total && last.clients.length > 0 ? loaded : undefined
    },
    placeholderData: keepPreviousData,
    enabled: params.enabled ?? true,
  })
}

/** The gym's tags for the filter panel. */
export function useClientTags() {
  const api = useApi()
  return useQuery({
    queryKey: ['client-tags'] as const,
    queryFn: () => api.get<{ tags: ClientTag[] }>('/v1/coach/tags'),
  })
}

/** How many clients the caller has active, invited and archived: the numbers under the title and in the filter. */
export function useClientCounts() {
  const api = useApi()
  return useQuery({
    queryKey: ['client-counts'] as const,
    queryFn: () => api.get<ClientCounts>('/v1/coach/clients/counts'),
  })
}

/** After an invitation changes, the Invited list and every count are stale. */
function useRefreshClients() {
  const queryClient = useQueryClient()
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['clients'] }),
      queryClient.invalidateQueries({ queryKey: ['client-counts'] }),
      queryClient.invalidateQueries({ queryKey: ['client-overview'] }),
      queryClient.invalidateQueries({ queryKey: ['coach-clients'] }),
      queryClient.invalidateQueries({ queryKey: keys.summary }),
    ])
}

export type CreateClientInvitation = {
  firstName: string
  lastName: string
  email: string
  /** Head coach only. */
  coachUserId?: string
  services: { training: boolean; nutrition: boolean; checkins: boolean; touchpoints: boolean; autonomy: boolean }
  /** Optional details about the client (CW-ADR-032); only what was filled in. */
  details?: ClientInviteDetails
}

/** What the coach may fill in when adding a client. All of it is optional. */
export type ClientInviteDetails = {
  goal?: string
  referredBy?: string
  timeZone?: string
  profile?: {
    dateOfBirth?: string
    sex?: string
    heightCm?: number
    phone?: string
    address?: { line1?: string; line2?: string; city?: string; state?: string; pinCode?: string }
  }
  targets?: {
    calories?: number
    protein?: number
    carbs?: number
    fat?: number
    fibre?: number
    steps?: number
    weeklyWorkouts?: number
    water?: number
    bodyWeightKg?: number
  }
}

/**
 * Adds a client: active at once, no invitation (CW-ADR-033). They see what the coach filled in when they log in
 * to the FitSphere app with the same email.
 */
export function useAddClient() {
  const api = useApi()
  const refresh = useRefreshClients()
  const refreshTeam = useRefreshTeam()
  return useMutation({
    mutationFn: (input: CreateClientInvitation) => api.post<{ client: { userId: string } }>('/v1/coach/clients', input),
    onSuccess: async () => {
      await Promise.all([refresh(), refreshTeam()])
    },
  })
}

/** Invites a client. They appear under Invited until they accept. */
export function useCreateClientInvitation() {
  const api = useApi()
  const refresh = useRefreshClients()
  return useMutation({
    mutationFn: (input: CreateClientInvitation) => api.post<ClientInviteResult>('/v1/coach/client-invitations', input),
    onSuccess: refresh,
  })
}

/**
 * Development only: accepts an invitation as a fake client, so the Invited client becomes Active without the
 * client app. The server has the route only when ALLOW_SIMULATED_ACCEPT is on (CW-ADR-030).
 */
export function useSimulateAcceptClient() {
  const api = useApi()
  const refresh = useRefreshTeam()
  return useMutation({
    mutationFn: (invitationId: string) => api.post<{ client: { userId: string } }>(`/v1/coach/client-invitations/${invitationId}/simulate-accept`, {}),
    onSuccess: refresh,
  })
}

/** A new link and a new 7 days for an invited client. */
export function useResendClientInvitation() {
  const api = useApi()
  const refresh = useRefreshClients()
  return useMutation({
    mutationFn: (invitationId: string) => api.post<ClientInviteResult>(`/v1/coach/client-invitations/${invitationId}/resend`, {}),
    onSuccess: refresh,
  })
}

export function useCancelClientInvitation() {
  const api = useApi()
  const refresh = useRefreshClients()
  return useMutation({
    mutationFn: (invitationId: string) => api.post<{ ok: true }>(`/v1/coach/client-invitations/${invitationId}/cancel`, {}),
    onSuccess: refresh,
  })
}

/** One client's coaching services (the five switches). */
export function useClientServices(clientUserId: string) {
  const api = useApi()
  return useQuery({
    queryKey: ['client-services', clientUserId] as const,
    queryFn: () => api.get<{ services: ClientServices }>(`/v1/coach/clients/${clientUserId}/services`),
  })
}

/** Saves only the switches that changed. */
export function useUpdateClientServices() {
  const api = useApi()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: { clientUserId: string; changes: Partial<ClientServices> }) =>
      api.patch<{ services: ClientServices }>(`/v1/coach/clients/${input.clientUserId}/services`, input.changes),
    onSuccess: async (data, input) => {
      queryClient.setQueryData(['client-services', input.clientUserId], data)
      // a switched-off service drops its alerts (CW-ADR-039)
      await queryClient.invalidateQueries({ queryKey: ['dashboard-alerts'] })
    },
  })
}

/**
 * Compliance and needs over every active client the caller can see: the tiles and the NEEDS filter counts.
 * `coaches` narrows it to those coaches' clients (the Dashboard's "Showing" switcher).
 */
export function useClientOverview(coaches: string[] = []) {
  const api = useApi()
  return useQuery({
    queryKey: ['client-overview', coaches] as const,
    queryFn: () => api.get<ClientOverview>(`/v1/coach/clients/overview${coaches.length > 0 ? `?coaches=${coaches.join(',')}` : ''}`),
    placeholderData: keepPreviousData,
  })
}

/** The Dashboard's Touchpoints list over its dates, page by page. `coaches` is the "Showing" switcher. */
export function useTouchpointClients(coaches: string[], range: { from: string; to: string }, pageSize = 10) {
  const api = useApi()
  return useInfiniteQuery({
    queryKey: ['dashboard-touchpoints', coaches, range.from, range.to, pageSize] as const,
    initialPageParam: 0,
    queryFn: ({ pageParam }) => {
      const qs = new URLSearchParams({ limit: String(pageSize), offset: String(pageParam), from: range.from, to: range.to })
      if (coaches.length > 0) qs.set('coaches', coaches.join(','))
      return api.get<TouchpointClientsPage>(`/v1/coach/dashboard/touchpoints?${qs.toString()}`)
    },
    getNextPageParam: (last, all) => {
      const loaded = all.reduce((sum, page) => sum + page.clients.length, 0)
      return loaded < last.total && last.clients.length > 0 ? loaded : undefined
    },
  })
}

export type DashboardAlertsParams = {
  search: string
  coaches: string[]
  /** Keep clients with any of these alerts; empty = every client with an alert. */
  alerts: AlertKey[]
  sort: 'urgent' | 'name' | 'newest'
  /** true: the clients the caller has snoozed. */
  snoozed?: boolean
  /** The Dashboard's dates, both included; left out, the rules as they stand now. */
  range?: { from: string; to: string }
}

/** Needs attention on the Dashboard (D09.2), page by page. */
export function useDashboardAlerts(params: DashboardAlertsParams, pageSize = 6) {
  const api = useApi()
  const search = params.search.trim()
  const snoozed = params.snoozed ?? false
  return useInfiniteQuery({
    queryKey: ['dashboard-alerts', search, params.coaches, params.alerts, params.sort, snoozed, params.range?.from ?? null, params.range?.to ?? null, pageSize] as const,
    initialPageParam: 0,
    queryFn: ({ pageParam }) => {
      const qs = new URLSearchParams({ limit: String(pageSize), offset: String(pageParam), sort: params.sort })
      if (search) qs.set('q', search)
      if (params.coaches.length > 0) qs.set('coaches', params.coaches.join(','))
      if (params.alerts.length > 0) qs.set('alerts', params.alerts.join(','))
      if (snoozed) qs.set('snoozed', 'true')
      if (params.range) {
        qs.set('from', params.range.from)
        qs.set('to', params.range.to)
      }
      return api.get<DashboardAlertsPage>(`/v1/coach/dashboard/alerts?${qs.toString()}`)
    },
    getNextPageParam: (last, all) => {
      const loaded = all.reduce((sum, page) => sum + page.clients.length, 0)
      return loaded < last.total && last.clients.length > 0 ? loaded : undefined
    },
    placeholderData: keepPreviousData,
  })
}

/** Hide a client's alerts from the caller until 00:00 of `until` (YYYY-MM-DD, the gym's day). */
export function useSnoozeClient() {
  const api = useApi()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: { clientUserId: string; until: string }) =>
      api.post<{ until: string; snoozedUntil: string }>(`/v1/coach/clients/${input.clientUserId}/snooze`, { until: input.until }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['dashboard-alerts'] }),
  })
}

/** Show a snoozed client's alerts again now. */
export function useUnsnoozeClient() {
  const api = useApi()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (clientUserId: string) => api.del(`/v1/coach/clients/${clientUserId}/snooze`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['dashboard-alerts'] }),
  })
}
