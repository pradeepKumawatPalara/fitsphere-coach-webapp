import { useInfiniteQuery } from '@tanstack/react-query'

import { useApi } from '@/features/auth/auth-context'
import type { FeedPage, FeedType } from '@/lib/api'
import type { DashboardScope } from './needs'

// Server state of the Live feed (D09.3 slice S3, spec 7.2). The "Showing" switcher and the dates narrow it,
// as they narrow Needs attention; the card's type filter picks workouts, meals or both. Pages follow a cursor, so new
// items never shift what is already loaded.

export const FEED_PAGE_SIZE = 10

export function useFeed(scope: DashboardScope, type: FeedType) {
  const api = useApi()
  return useInfiniteQuery({
    queryKey: ['dashboard', 'feed', type, scope.coaches, scope.range.from, scope.range.to] as const,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => {
      const qs = new URLSearchParams({ limit: String(FEED_PAGE_SIZE) })
      if (type !== 'all') qs.set('type', type)
      if (scope.coaches.length > 0) qs.set('coaches', scope.coaches.join(','))
      qs.set('from', scope.range.from)
      qs.set('to', scope.range.to)
      if (pageParam) qs.set('cursor', pageParam)
      return api.get<FeedPage>(`/v1/coach/dashboard/feed?${qs.toString()}`)
    },
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  })
}
