import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { useApi } from '@/features/auth/auth-context'
import type { ClientDetail, ClientNote, ClientNotesPage, ClientProfileDetails, ClientProfileDetailsPatch, ClientTag } from '@/lib/api'

// Data hooks for D05.1 (tags, archive and restore, export) and D05.2 (the client page and its private notes).
// What each call may do, and who may do it, is decided by the API (CW-ADR-034, CW-ADR-035).

/** After a tag, an archive or a restore, the lists, counts and tiles are stale. */
function useRefreshClientLists() {
  const queryClient = useQueryClient()
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['clients'] }),
      queryClient.invalidateQueries({ queryKey: ['client'] }),
      queryClient.invalidateQueries({ queryKey: ['client-counts'] }),
      queryClient.invalidateQueries({ queryKey: ['client-overview'] }),
      queryClient.invalidateQueries({ queryKey: ['client-tags'] }),
      queryClient.invalidateQueries({ queryKey: ['coach-clients'] }),
      queryClient.invalidateQueries({ queryKey: ['coaches'] }),
    ])
}

export function useClient(clientUserId: string) {
  const api = useApi()
  return useQuery({ queryKey: ['client', clientUserId] as const, queryFn: () => api.get<ClientDetail>(`/v1/coach/clients/${clientUserId}`) })
}

// ---- profile details and daily targets (CW-ADR-045, Proposed) ----

const detailsKey = (clientUserId: string) => ['client-details', clientUserId] as const

export function useClientProfileDetails(clientUserId: string, options: { enabled?: boolean } = {}) {
  const api = useApi()
  return useQuery({
    queryKey: detailsKey(clientUserId),
    queryFn: () => api.get<{ details: ClientProfileDetails }>(`/v1/coach/clients/${clientUserId}/details`),
    enabled: options.enabled ?? true,
    // personal data: do not keep it around after the card is gone
    gcTime: 0,
    retry: false,
  })
}

export function useUpdateClientProfileDetails(clientUserId: string) {
  const api = useApi()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (patch: ClientProfileDetailsPatch) => api.patch<{ saved: string[] }>(`/v1/coach/clients/${clientUserId}/details`, patch),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: detailsKey(clientUserId) }),
  })
}

// ---- tags ----

export function useCreateTag() {
  const api = useApi()
  const refresh = useRefreshClientLists()
  return useMutation({ mutationFn: (name: string) => api.post<{ tag: ClientTag }>('/v1/coach/tags', { name }), onSuccess: refresh })
}

export function useRenameTag() {
  const api = useApi()
  const refresh = useRefreshClientLists()
  return useMutation({
    mutationFn: (input: { id: string; name: string }) => api.patch<{ tag: { id: string; name: string } }>(`/v1/coach/tags/${input.id}`, { name: input.name }),
    onSuccess: refresh,
  })
}

export function useDeleteTag() {
  const api = useApi()
  const refresh = useRefreshClientLists()
  return useMutation({ mutationFn: (id: string) => api.del(`/v1/coach/tags/${id}`), onSuccess: refresh })
}

/** Replaces a client's tags with the list sent. */
export function useSetClientTags() {
  const api = useApi()
  const refresh = useRefreshClientLists()
  return useMutation({
    mutationFn: (input: { clientUserId: string; tagIds: string[] }) => api.patch<{ tags: Array<{ id: string; name: string }> }>(`/v1/coach/clients/${input.clientUserId}/tags`, { tagIds: input.tagIds }),
    onSuccess: refresh,
  })
}

// ---- archive and restore ----

export function useArchiveClient() {
  const api = useApi()
  const refresh = useRefreshClientLists()
  return useMutation({ mutationFn: (clientUserId: string) => api.post<void>(`/v1/coach/clients/${clientUserId}/archive`, {}), onSuccess: refresh })
}

/** `coachUserId` is for the head coach, when the client's previous coach has left. */
export function useRestoreClient() {
  const api = useApi()
  const refresh = useRefreshClientLists()
  return useMutation({
    mutationFn: (input: { clientUserId: string; coachUserId?: string }) =>
      api.post<void>(`/v1/coach/clients/${input.clientUserId}/restore`, input.coachUserId ? { coachUserId: input.coachUserId } : {}),
    onSuccess: refresh,
  })
}

// ---- export ----

/** "Export all": the API builds the file from the same list the person sees, and records it. */
export function useExportAll() {
  const api = useApi()
  return useMutation({ mutationFn: (query: string) => api.text(`/v1/coach/clients/export?${query}`) })
}

/** A file the browser built from rows already on the page: the API only records that it happened. */
export function useRecordExport() {
  const api = useApi()
  return useMutation({ mutationFn: (input: { scope: 'selected' | 'page'; rowCount: number; fields: string[] }) => api.post<void>('/v1/coach/clients/export-audit', input) })
}

// ---- private notes ----

const notesKey = (clientUserId: string) => ['client-notes', clientUserId] as const

export function useClientNotes(clientUserId: string) {
  const api = useApi()
  return useQuery({ queryKey: notesKey(clientUserId), queryFn: () => api.get<ClientNotesPage>(`/v1/coach/clients/${clientUserId}/notes?limit=50`) })
}

function useRefreshNotes(clientUserId: string) {
  const queryClient = useQueryClient()
  return () => queryClient.invalidateQueries({ queryKey: notesKey(clientUserId) })
}

export function useAddNote(clientUserId: string) {
  const api = useApi()
  const refresh = useRefreshNotes(clientUserId)
  return useMutation({ mutationFn: (input: { body: string; pinned?: boolean }) => api.post<{ note: ClientNote }>(`/v1/coach/clients/${clientUserId}/notes`, input), onSuccess: refresh })
}

export function useUpdateNote(clientUserId: string) {
  const api = useApi()
  const refresh = useRefreshNotes(clientUserId)
  return useMutation({
    mutationFn: (input: { id: string; body?: string; pinned?: boolean }) => {
      const { id, ...change } = input
      return api.patch<{ note: ClientNote }>(`/v1/coach/clients/${clientUserId}/notes/${id}`, change)
    },
    onSuccess: refresh,
  })
}

export function useDeleteNote(clientUserId: string) {
  const api = useApi()
  const refresh = useRefreshNotes(clientUserId)
  return useMutation({ mutationFn: (id: string) => api.del(`/v1/coach/clients/${clientUserId}/notes/${id}`), onSuccess: refresh })
}
