import { useRef, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { ChevronDown } from 'lucide-react'

import { ErrorState, LoadingState } from '@/components/page-states'
import { Button } from '@/components/ui/button'
import type { FeedItem, FeedMeal, FeedType, FeedWorkout } from '@/lib/api'
import { cn } from '@/lib/utils'
import { dayIn } from './alerts'
import { AutoLoadMore } from './auto-load-more'
import { duration, feedTime, fmt, mealHeadline, mealSummary, workoutHeadline } from './feed'
import type { DashboardScope } from './needs'
import { useFeed } from './use-feed'

// The Live feed of the design's right column (Main2, "Live feed collapsed headlines"; D09.3 slice S3, spec 5.3).
// Each item is a one-line headline; clicking it opens the details. Workouts the client finished and meals they logged;
// the Type filter picks one or both. Meals take no reactions (Dashboard owner, 2 Dec 2026). A workout's reactions,
// comments and sets come from the Clients tab (D07.2, D07.1) and are added next; until then it links to the calendar.

const TYPES: ReadonlyArray<{ value: FeedType; label: string }> = [
  { value: 'all', label: 'Everything' },
  { value: 'workout', label: 'Workouts' },
  { value: 'meal', label: 'Meals' },
]
const EMPTY: Record<FeedType, string> = {
  all: 'Workouts and meals your clients log in the last 7 days will show here.',
  workout: 'Workouts your clients finish in the last 7 days will show here.',
  meal: 'Meals your clients log in the last 7 days will show here.',
}

export function LiveFeedCard({ scope, timeZone }: { scope: DashboardScope; timeZone: string }) {
  const [type, setType] = useState<FeedType>('all')
  const feed = useFeed(scope, type)
  const [open, setOpen] = useState<string[]>([])
  const scroller = useRef<HTMLDivElement>(null)
  const items = (feed.data?.pages ?? []).flatMap((p) => p.items)
  const now = new Date()
  const today = dayIn(now, timeZone)
  const toggle = (id: string) => setOpen((o) => (o.includes(id) ? o.filter((x) => x !== id) : [...o, id]))

  return (
    <section aria-labelledby="live-feed-heading" className="rounded-[1.375rem] border border-border bg-card p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="live-feed-heading" className="flex-1 text-lg font-extrabold">
          Live feed
        </h2>
        <select
          aria-label="Show in the feed"
          value={type}
          onChange={(e) => setType(e.target.value as FeedType)}
          className="h-9 rounded-xl border border-border bg-card px-2.5 text-[0.8125rem] font-bold text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          {TYPES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
      </div>
      <div className="mt-3.5">
        {feed.isPending ? (
          <LoadingState label="Loading the live feed" />
        ) : feed.isError ? (
          <div className="space-y-3">
            <ErrorState title="We could not load the live feed">Check your connection, then try again.</ErrorState>
            <Button variant="outline" onClick={() => void feed.refetch()}>
              Retry
            </Button>
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-2xl bg-field p-4">
            <p className="text-sm font-bold">No activity yet</p>
            <p className="mt-0.5 text-[0.8125rem] text-muted-foreground">{EMPTY[type]}</p>
          </div>
        ) : (
          // with items: a fixed height on every screen, scrolling inside and loading more at the bottom (5.6)
          <div ref={scroller} className="h-[24rem] overflow-y-auto pr-1">
            <ul aria-label="Recent activity">
              {items.map((item) => (
                <FeedRow
                  key={item.id}
                  item={item}
                  open={open.includes(item.id)}
                  onToggle={() => toggle(item.id)}
                  time={feedTime(item.at, now, timeZone)}
                  today={today}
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

type RowProps = { item: FeedItem; open: boolean; onToggle: () => void; time: string; today: string }

function FeedRow({ item, open, onToggle, time, today }: RowProps) {
  const headline = item.kind === 'workout' ? workoutHeadline(item) : mealHeadline(item)
  return (
    <li className="border-t border-border py-3 first:border-t-0">
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex w-full items-start gap-2 rounded-[0.625rem] text-left focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        <span className="min-w-0 flex-1">
          <span className="block text-xs font-bold text-muted-foreground">
            {time} · {item.kind === 'workout' ? 'Workout' : 'Meal'}
          </span>
          <b className="mt-0.5 block text-sm break-words">{headline}</b>
        </span>
        <ChevronDown aria-hidden="true" className={cn('mt-1 size-4 flex-none text-muted-foreground transition-transform', open && 'rotate-180')} />
      </button>
      {open ? item.kind === 'workout' ? <WorkoutDetails workout={item} /> : <MealDetails meal={item} today={today} /> : null}
    </li>
  )
}

function MealDetails({ meal, today }: { meal: FeedMeal; today: string }) {
  const totals = meal.dayTotals
  return (
    <div className="mt-2 space-y-1.5">
      <p className="text-[0.8125rem] text-muted-foreground">{mealSummary(meal)}</p>
      {totals ? (
        <p className="text-xs font-bold">
          {meal.day === today ? 'Today so far' : 'That day'}: Calories {fmt(totals.kcal)}
          {totals.kcalTarget === null ? '' : ` / ${fmt(totals.kcalTarget)}`} · Protein {fmt(totals.proteinG)}
          {totals.proteinTarget === null ? '' : ` / ${fmt(totals.proteinTarget)}`} g
        </p>
      ) : null}
    </div>
  )
}

function WorkoutDetails({ workout }: { workout: FeedWorkout }) {
  const took = duration(workout.durationSeconds)
  const name = workout.client.name ?? 'the client'
  return (
    <div className="mt-2 flex flex-wrap items-center gap-3">
      {took ? <p className="text-[0.8125rem] text-muted-foreground">Workout timer: {took}</p> : null}
      <Link
        to="/clients/$clientId/calendar"
        params={{ clientId: workout.client.userId }}
        aria-label={`Open ${name}'s calendar`}
        className="rounded-md text-[0.8125rem] font-bold text-accent-text hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        Open in calendar
      </Link>
    </div>
  )
}
