import { useInfiniteQuery } from '@tanstack/react-query'

import { useApi } from '@/features/auth/auth-context'
import type { FeedPage } from '@/lib/api'
import type { DashboardScope } from './needs'

// Server state of the Live feed (D09.3 slice S3, spec 7.2). The "Showing" switcher and the header search narrow it,
// as they narrow Needs attention. Pages follow a cursor, so new items never shift what is already loaded.

export const FEED_PAGE_SIZE = 10

export function useFeed(scope: DashboardScope) {
  const api = useApi()
  return useInfiniteQuery({
    queryKey: ['dashboard', 'feed', scope.search, scope.coaches] as const,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => {
      const qs = new URLSearchParams({ limit: String(FEED_PAGE_SIZE) })
      if (scope.search) qs.set('q', scope.search)
      if (scope.coaches.length > 0) qs.set('coaches', scope.coaches.join(','))
      if (pageParam) qs.set('cursor', pageParam)
      return api.get<FeedPage>(`/v1/coach/dashboard/feed?${qs.toString()}`)
    },
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  })
}
