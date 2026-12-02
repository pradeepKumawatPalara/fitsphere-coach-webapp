import { useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'

import { ErrorState, LoadingState } from '@/components/page-states'
import { Button } from '@/components/ui/button'
import type { FeedMeal } from '@/lib/api'
import { cn } from '@/lib/utils'
import { dayIn } from './alerts'
import { AutoLoadMore } from './auto-load-more'
import { feedTime, fmt, mealHeadline, mealSummary } from './feed'
import type { DashboardScope } from './needs'
import { useFeed } from './use-feed'

// The Live feed of the design's right column (Main2, "Live feed collapsed headlines"; D09.3 slice S3, spec 5.3).
// Each item is a one-line headline; clicking it opens the details. Meals for now: they take no reactions (Dashboard
// owner, 2 Dec 2026). Finished workouts, with reactions and comments from the Clients tab (D07.2), come later; the
// Everything / Workouts / Meals filter is added with them.

export function LiveFeedCard({ scope, timeZone }: { scope: DashboardScope; timeZone: string }) {
  const feed = useFeed(scope)
  const [open, setOpen] = useState<string[]>([])
  const scroller = useRef<HTMLDivElement>(null)
  const items = (feed.data?.pages ?? []).flatMap((p) => p.items)
  const now = new Date()
  const toggle = (id: string) => setOpen((o) => (o.includes(id) ? o.filter((x) => x !== id) : [...o, id]))

  return (
    <section
      aria-labelledby="live-feed-heading"
      className="rounded-[1.375rem] border border-border bg-card p-5"
    >
      <h2 id="live-feed-heading" className="text-lg font-extrabold">
        Live feed
      </h2>
      <div className="mt-3.5">
        {feed.isPending ? (
          <LoadingState label="Loading the live feed" />
        ) : feed.isError ? (
          <div className="space-y-3">
            <ErrorState title="We could not load the live feed">
              Check your connection, then try again.
            </ErrorState>
            <Button variant="outline" onClick={() => void feed.refetch()}>
              Retry
            </Button>
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-2xl bg-field p-4">
            <p className="text-sm font-bold">No activity yet</p>
            <p className="mt-0.5 text-[0.8125rem] text-muted-foreground">
              Meals your clients log in the last 7 days will show here.
            </p>
          </div>
        ) : (
          // with items: a fixed height on every screen, scrolling inside and loading more at the bottom (5.6)
          <div ref={scroller} className="h-[24rem] overflow-y-auto pr-1">
            <ul aria-label="Recent activity">
              {items.map((item) => (
                <MealItem
                  key={item.id}
                  meal={item}
                  open={open.includes(item.id)}
                  onToggle={() => toggle(item.id)}
                  time={feedTime(item.at, now, timeZone)}
                  today={dayIn(now, timeZone)}
                />
              ))}
            </ul>
            <AutoLoadMore
              rootRef={scroller}
              hasMore={feed.hasNextPage}
              loading={feed.isFetchingNextPage}
              onMore={() => void feed.fetchNextPage()}
              label="Loading more activity"
            />
          </div>
        )}
      </div>
    </section>
  )
}

function MealItem({
  meal,
  open,
  onToggle,
  time,
  today,
}: {
  meal: FeedMeal
  open: boolean
  onToggle: () => void
  time: string
  today: string
}) {
  const headline = mealHeadline(meal)
  const totals = meal.dayTotals
  return (
    <li className="border-t border-border py-3 first:border-t-0">
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex w-full items-start gap-2 rounded-[0.625rem] text-left focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        <span className="min-w-0 flex-1">
          <span className="block text-xs font-bold text-muted-foreground">{time} · Meal</span>
          <b className="mt-0.5 block text-sm break-words">{headline}</b>
        </span>
        <ChevronDown
          aria-hidden="true"
          className={cn(
            'mt-1 size-4 flex-none text-muted-foreground transition-transform',
            open && 'rotate-180',
          )}
        />
      </button>
      {open ? (
        <div className="mt-2 space-y-1.5">
          <p className="text-[0.8125rem] text-muted-foreground">{mealSummary(meal)}</p>
          {totals ? (
            <p className="text-xs font-bold">
              {meal.day === today ? 'Today so far' : 'That day'}: Calories {fmt(totals.kcal)}
              {totals.kcalTarget === null ? '' : ` / ${fmt(totals.kcalTarget)}`} · Protein{' '}
              {fmt(totals.proteinG)}
              {totals.proteinTarget === null ? '' : ` / ${fmt(totals.proteinTarget)}`} g
            </p>
          ) : null}
        </div>
      ) : null}
    </li>
  )
}
