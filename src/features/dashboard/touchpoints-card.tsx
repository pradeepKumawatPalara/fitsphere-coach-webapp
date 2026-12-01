import { Link } from '@tanstack/react-router'

import { ErrorState, LoadingState } from '@/components/page-states'
import { Button } from '@/components/ui/button'
import { UserAvatar } from '@/components/user-avatar'
import { useClients } from '@/features/app/queries'
import { toneFor } from '@/lib/avatar-tone'
import { TOUCHPOINT_PAGE_SIZE, isActiveClient, type DashboardScope } from './needs'

/** "No touchpoint yet this week": clients nobody has commented on, reacted to or planned for this week. */
export function TouchpointsCard({ scope }: { scope: DashboardScope }) {
  const list = useClients(
    { search: scope.search, status: 'active', coaches: scope.coaches, tags: [], needs: ['no_touchpoint'], sort: 'urgent' },
    TOUCHPOINT_PAGE_SIZE,
  )
  const rows = (list.data?.pages ?? []).flatMap((p) => p.clients).filter(isActiveClient)
  const total = list.data?.pages[0]?.total

  return (
    <section aria-labelledby="touchpoints-heading" className="rounded-[1.375rem] border border-border bg-card p-5">
      <div className="flex flex-wrap items-center gap-2.5">
        <h2 id="touchpoints-heading" className="flex-1 text-lg font-extrabold">
          No touchpoint yet this week{total !== undefined ? ` · ${total}` : ''}
        </h2>
        {list.hasNextPage ? (
          <button
            type="button"
            className="rounded-md text-[0.8125rem] font-bold text-accent-text hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
            disabled={list.isFetchingNextPage}
            onClick={() => void list.fetchNextPage()}
          >
            {list.isFetchingNextPage ? 'Loading…' : 'Show more'}
          </button>
        ) : null}
      </div>
      <p className="mt-1 mb-1.5 text-[0.8125rem] text-muted-foreground">A comment, a reaction or a change to their calendar counts.</p>

      {list.isPending ? (
        <LoadingState label="Loading clients without a touchpoint" />
      ) : list.isError ? (
        <div className="space-y-3">
          <ErrorState title="We could not load these clients">Check your connection, then try again.</ErrorState>
          <Button variant="outline" onClick={() => void list.refetch()}>
            Retry
          </Button>
        </div>
      ) : rows.length === 0 ? (
        <p className="py-2 text-sm font-bold">Every client has had a touchpoint this week.</p>
      ) : (
        <ul>
          {rows.map((client) => {
            const name = client.name ?? 'Unnamed client'
            const tp = client.compliance?.touchpoints
            return (
              <li key={client.userId} className="flex items-center gap-2.5 border-t border-border py-2.5 first:border-t-0">
                <UserAvatar name={name} tone={toneFor(client.userId)} className="size-[2.125rem] text-xs" />
                <b className="min-w-0 truncate text-sm">{name}</b>
                <span className="flex-1 text-xs text-muted-foreground">{tp ? `${tp.thisWeek} of ${tp.goal} this week` : ''}</span>
                <Button asChild variant="outline" className="h-9 rounded-xl px-3 text-[0.8125rem] font-extrabold">
                  <Link to="/clients/$clientId/calendar" params={{ clientId: client.userId }} aria-label={`Open ${name}'s calendar`}>
                    Open calendar
                  </Link>
                </Button>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
