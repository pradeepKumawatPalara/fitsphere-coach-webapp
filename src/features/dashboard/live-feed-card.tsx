import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ChevronDown } from 'lucide-react'

import { ErrorState, LoadingState } from '@/components/page-states'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { useConversation } from '@/features/calendar/conversation-queries'
import { WorkoutConversation } from '@/features/calendar/workout-conversation'
import type { FeedItem, FeedMeal, FeedType, FeedWorkout } from '@/lib/api'
import { FROM_DASHBOARD } from '@/lib/router-history'
import { cn } from '@/lib/utils'
import { dayIn, shortDate } from './alerts'
import { AutoLoadMore } from './auto-load-more'
import { duration, feedTime, fmt, mealHeadline, mealSummary, workoutHeadline } from './feed'
import type { DashboardScope } from './needs'
import { useFeed } from './use-feed'

// The Live feed of the design's right column (Main2, "Live feed collapsed headlines"; D09.3 slice S3, spec 5.3).
// Each item is a one-line headline; clicking it opens the details. Workouts the client finished and meals they logged;
// the Type filter picks one or both. Meals take no reactions (Dashboard owner, 2 Dec 2026). An opened workout reuses
// the Clients tab, never a copy of it: a one-line summary of its reactions and comments, "React and comment", which opens
// the calendar's own WorkoutConversation (D07.2) in a side panel at the width it was made for (Dashboard owner, 3 Dec
// 2026: no squeezing it into the narrow column, no sideways scrolling), and "See sets and notes", which opens the
// calendar's results drawer through its deep link `?workout=<id>` (D07.1). A reaction or client comment is a touchpoint.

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

/**
 * A reaction or comment given in the feed is a touchpoint, so the Dashboard's touchpoint numbers (the tile and the
 * "Touchpoints for this week" card) are asked for again. The Clients tab's conversation code updates only its own
 * thread, so this watches that thread's data change after its first load, without changing that code.
 */
function useRefreshTouchpointsOnConversation() {
  const queryClient = useQueryClient()
  useEffect(
    () =>
      queryClient.getQueryCache().subscribe((event) => {
        if (event.type !== 'updated' || event.action.type !== 'success') return
        // the hash is the key as JSON: ["calendar-conversation", clientId, workoutId]
        if (!event.query.queryHash.startsWith('["calendar-conversation"') || event.query.state.dataUpdateCount < 2) return
        void queryClient.invalidateQueries({ queryKey: ['client-overview'] })
        void queryClient.invalidateQueries({ queryKey: ['clients'] })
        void queryClient.invalidateQueries({ queryKey: ['dashboard-touchpoints'] })
      }),
    [queryClient],
  )
}

export function LiveFeedCard({ scope, timeZone }: { scope: DashboardScope; timeZone: string }) {
  useRefreshTouchpointsOnConversation()
  const [type, setType] = useState<FeedType>('all')
  const feed = useFeed(scope, type)
  const [open, setOpen] = useState<string[]>([])
  const scroller = useRef<HTMLDivElement>(null)
  const items = (feed.data?.pages ?? []).flatMap((p) => p.items)
  const now = new Date()
  const today = dayIn(now, timeZone)
  const toggle = (id: string) => setOpen((o) => (o.includes(id) ? o.filter((x) => x !== id) : [...o, id]))
  const [talking, setTalking] = useState<FeedWorkout | null>(null)

  return (
    <section aria-labelledby="live-feed-heading" className="flex flex-col rounded-[1.375rem] border border-border bg-card p-5">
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
      <div className="mt-3.5 flex min-h-0 flex-1 flex-col">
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
          // with items: a height that fits the rows up to a maximum, then scrolling inside and loading more at the bottom (5.6)
          <div ref={scroller} className="min-h-0 max-h-[24rem] flex-1 overflow-x-hidden overflow-y-auto pr-1">
            <ul aria-label="Recent activity">
              {items.map((item) => (
                <FeedRow
                  key={item.id}
                  item={item}
                  open={open.includes(item.id)}
                  onToggle={() => toggle(item.id)}
                  time={feedTime(item.at, now, timeZone)}
                  today={today}
                  onTalk={setTalking}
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
      <ConversationPanel workout={talking} onClose={() => setTalking(null)} />
    </section>
  )
}

type RowProps = { item: FeedItem; open: boolean; onToggle: () => void; time: string; today: string; onTalk: (w: FeedWorkout) => void }

function FeedRow({ item, open, onToggle, time, today, onTalk }: RowProps) {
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
      {open ? item.kind === 'workout' ? <WorkoutDetails workout={item} onTalk={() => onTalk(item)} /> : <MealDetails meal={item} today={today} /> : null}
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

/** "2 reactions · 3 comments", from the Clients tab's own conversation data (read only). */
function ConversationSummary({ workout }: { workout: FeedWorkout }) {
  const thread = useConversation(workout.client.userId, workout.activityId)
  if (!thread.data) return null
  const reactions = thread.data.reactions.reduce((sum, r) => sum + r.count, 0)
  const comments = thread.data.comments.length
  const words = [
    reactions ? `${reactions} ${reactions === 1 ? 'reaction' : 'reactions'}` : null,
    comments ? `${comments} ${comments === 1 ? 'comment' : 'comments'}` : null,
  ].filter(Boolean)
  return <p className="text-[0.8125rem] text-muted-foreground">{words.length > 0 ? words.join(' · ') : 'No reactions or comments yet'}</p>
}

function WorkoutDetails({ workout, onTalk }: { workout: FeedWorkout; onTalk: () => void }) {
  const took = duration(workout.durationSeconds)
  const name = workout.client.name ?? 'the client'
  const title = workout.title ?? 'this workout'
  return (
    <div className="mt-2 space-y-2">
      {took ? <p className="text-[0.8125rem] text-muted-foreground">Workout timer: {took}</p> : null}
      <ConversationSummary workout={workout} />
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="outline" className="h-9 rounded-xl px-3 text-[0.8125rem] font-extrabold" aria-label={`React and comment on ${name}'s ${title}`} onClick={onTalk}>
          React and comment
        </Button>
        <Link
          to="/clients/$clientId/calendar"
          params={{ clientId: workout.client.userId }}
          search={{ workout: workout.activityId }}
          state={FROM_DASHBOARD}
          aria-label={`See ${name}'s sets and notes for ${title}`}
          className="rounded-md text-[0.8125rem] font-bold text-accent-text hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          See sets and notes
        </Link>
      </div>
    </div>
  )
}

/** The Clients tab's conversation of one workout, in a side panel over the Dashboard (as the calendar shows it). */
function ConversationPanel({ workout, onClose }: { workout: FeedWorkout | null; onClose: () => void }) {
  return (
    <Sheet open={workout !== null} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-full gap-0 overflow-y-auto p-0 sm:max-w-[38.75rem] data-[side=right]:sm:max-w-[38.75rem]">
        {workout ? (
          <>
            <SheetHeader className="border-b border-border px-[1.375rem] py-[1.125rem] pr-14">
              <SheetTitle className="text-lg font-extrabold">{workout.title ?? 'Workout'}</SheetTitle>
              <SheetDescription>
                {workout.client.name ?? 'Client'} · {shortDate(workout.day)}
              </SheetDescription>
            </SheetHeader>
            <div className="pt-3">
              <WorkoutConversation clientId={workout.client.userId} id={workout.activityId} clientName={workout.client.name ?? 'the client'} />
            </div>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  )
}
