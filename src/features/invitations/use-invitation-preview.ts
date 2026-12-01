import { useQuery } from '@tanstack/react-query'

import { apiFetchPublic, type InvitationPreview } from '@/lib/api'

/** What the invitation link says, read without signing in (CW-ADR-031). Off when there is no link. */
export function useInvitationPreview(token: string | undefined) {
  return useQuery({
    queryKey: ['invitation-preview', token] as const,
    queryFn: () => apiFetchPublic<InvitationPreview>(`/v1/coach/invitations/preview?token=${encodeURIComponent(token ?? '')}`),
    enabled: token !== undefined,
    // A bad link stays bad; do not hammer the rate-limited route.
    retry: false,
    staleTime: 60_000,
  })
}
