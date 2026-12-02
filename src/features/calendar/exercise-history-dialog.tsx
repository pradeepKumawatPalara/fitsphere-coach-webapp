import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query'
import { Search, X } from 'lucide-react'
import { useEffect, useId, useState } from 'react'

import { ErrorState } from '@/components/page-states'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useApi } from '@/features/auth/auth-context'
import type { ExerciseHistoryPage, ExerciseHistoryTab, HistoryExercise, HistoryMetric, HistoryWorkout } from '@/lib/api'
import { cn } from '@/lib/utils'
import { longDay, metricLines, modeText, setLine } from './exercise-history'

// "Search workout history & metrics" (task D07.4, board "02c · History icon on an exercise opens search", CW-D-26):
// the dialog over the workout drawer that searches everything one client has logged. Close match is the default
// ("dumble" finds every dumbbell exercise), the switch makes it exact, and three tabs show the matches. The search
// and the maths are on the API (exercise-history route); this only asks and shows. Opened by the History icon of an
// exercise with that exercise's name already typed. The search text is never logged.

type Unit = 'kg' | 'lb'

const PAGE = 20
const PAGE_NAMES: Record<ExerciseHistoryTab, string> = {
  exercises: 'Exercise history',
  workouts: 'Workouts',
  metrics: 'Metrics',
}

function useDebounced<T>(value: T, ms: number): T {
  const [out, setOut] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setOut(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return out
}

const card = 'flex flex-col gap-2 rounded-2xl border border-border bg-background px-3.5 py-3'
const muted = 'text-xs text-muted-foreground'

function ExerciseCard({ item, unit }: { item: HistoryExercise; unit: Unit }) {
  return (
    <article className={card} aria-label={`${item.name}, ${longDay(item.day)}`}>
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <b className="text-sm">{item.workoutTitle ?? 'Workout'}</b>
        <span className="text-xs font-bold text-muted-foreground">{longDay(item.day)}</span>
      </div>
      <b className="block text-[0.9375rem] break-words">{item.name}</b>
      <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
        {item.sets.length === 0 ? <li className={muted}>No sets logged.</li> : null}
        {item.sets.map((s, i) => {
          const best = i === item.bestSetIndex
          return (
            <li
              key={i}
              className={cn(
                'inline-flex h-[1.625rem] items-center rounded-lg border px-2 text-xs font-extrabold',
                best ? 'border-primary bg-accent text-accent-text' : 'border-border bg-card',
              )}
            >
              {setLine(i, s, unit)}
              {best ? <span className="ml-1.5">· best set</span> : null}
            </li>
          )
        })}
      </ul>
    </article>
  )
}

function WorkoutCard({ item }: { item: HistoryWorkout }) {
  return (
    <article className={card} aria-label={`${item.title ?? 'Workout'}, ${longDay(item.day)}`}>
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <b className="text-sm">{item.title ?? 'Workout'}</b>
        <span className="text-xs font-bold text-muted-foreground">{longDay(item.day)}</span>
      </div>
      <p className="m-0 text-[0.8125rem] text-muted-foreground">Matched: {item.names.join(', ')}</p>
    </article>
  )
}

function Metric({ label, value, sub, good }: { label: string; value: string; sub: string; good?: boolean }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-xl border border-border bg-card px-3 py-2.5">
      <div className="text-[0.6875rem] font-extrabold tracking-wide text-muted-foreground uppercase">{label}</div>
      <div className={cn('text-[1.0625rem] font-extrabold tracking-tight whitespace-nowrap', good ? 'text-success' : '')}>
        {value}
      </div>
      <div className={muted}>{sub}</div>
    </div>
  )
}

function MetricCard({ item, unit }: { item: HistoryMetric; unit: Unit }) {
  const m = metricLines(item, unit)
  return (
    <article className={card} aria-label={`${item.name} metrics`}>
      <b className="block text-[0.9375rem] break-words">{item.name}</b>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(8.5rem,1fr))] gap-2">
        <Metric label="Best set" value={m.best} sub={m.bestOn} />
        <Metric label="Est. 1-rep max" value={m.oneRepMax} sub="from best set" />
        <Metric label="Sessions" value={m.sessions} sub={m.span} />
        <Metric label="Top weight" value={m.change} sub={m.changeSub} good={m.up} />
      </div>
    </article>
  )
}

export function ExerciseHistoryDialog({
  clientId,
  clientName,
  unit,
  initialQuery,
  onClose,
}: {
  clientId: string
  clientName: string
  unit: Unit
  initialQuery: string
  onClose: () => void
}) {
  const api = useApi()
  const labelId = useId()
  const [query, setQuery] = useState(initialQuery)
  const [exact, setExact] = useState(false)
  const [tab, setTab] = useState<ExerciseHistoryTab>('exercises')
  const typed = useDebounced(query.trim(), 250)

  const result = useInfiniteQuery({
    // the key holds the search text on purpose (the request log has no query string); it is not logged anywhere
    queryKey: ['exercise-history', clientId, { q: typed, exact, tab }],
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      api.get<ExerciseHistoryPage>(
        `/v1/coach/clients/${clientId}/exercise-history?${new URLSearchParams({
          q: typed,
          exact: exact ? '1' : '0',
          tab,
          limit: String(PAGE),
          offset: String(pageParam),
        })}`,
      ),
    getNextPageParam: (last, pages) => (last.hasMore ? pages.length * PAGE : undefined),
    placeholderData: keepPreviousData,
    staleTime: 0,
  })

  const pages = result.data?.pages ?? []
  const counts = pages[0]?.counts
  const shown = pages[0] ? pages[0].counts[tab] : 0
  const exercises = pages.flatMap((p) => (p.tab === 'exercises' ? p.items : []))
  const workouts = pages.flatMap((p) => (p.tab === 'workouts' ? p.items : []))
  const metrics = pages.flatMap((p) => (p.tab === 'metrics' ? p.items : []))
  const waiting = result.isPending || (result.isPlaceholderData && pages[0]?.tab !== tab)

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        showCloseButton={false}
        className="flex max-h-[calc(100vh-6rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[47.5rem]"
      >
        <DialogHeader className="flex-row items-start gap-3 px-[1.375rem] pt-5 pb-1.5">
          <div className="flex-1">
            <DialogTitle className="text-[1.375rem] font-extrabold tracking-tight">
              Search workout history &amp; metrics
            </DialogTitle>
            <DialogDescription className="mt-0.5">{clientName} · every workout logged</DialogDescription>
          </div>
          <Button variant="outline" size="icon" aria-label="Close" onClick={onClose}>
            <X aria-hidden="true" />
          </Button>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-3.5 px-[1.375rem] pt-3 pb-1">
          <label className="flex h-12 min-w-60 flex-1 items-center gap-2.5 rounded-[0.875rem] border-[1.5px] border-primary bg-background pr-2 pl-3.5 text-muted-foreground">
            <Search className="size-[1.125rem]" aria-hidden="true" />
            <input
              aria-label="Search exercises"
              placeholder="Search an exercise, e.g. dumbbell"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="min-w-0 flex-1 border-0 bg-transparent text-[0.9375rem] font-semibold text-foreground outline-none placeholder:font-medium placeholder:text-muted-foreground"
            />
            {query ? (
              <Button variant="ghost" size="icon-sm" aria-label="Clear search" onClick={() => setQuery('')}>
                <X aria-hidden="true" />
              </Button>
            ) : null}
          </label>
          <span className="inline-flex items-center gap-2.5 text-[0.8125rem] font-extrabold">
            <span id={labelId}>Exact match only</span>
            <Switch checked={exact} onCheckedChange={setExact} aria-labelledby={labelId} />
          </span>
        </div>
        <p className="m-0 px-[1.375rem] pt-1.5 text-xs font-bold text-muted-foreground" aria-live="polite">
          {modeText(typed, exact)}
        </p>

        <Tabs value={tab} onValueChange={(v) => setTab(v as ExerciseHistoryTab)} className="min-h-0 flex-1 gap-0">
          <TabsList variant="line" className="h-auto w-full justify-start gap-1 border-b border-border px-[1.375rem] pt-2.5">
            {(Object.keys(PAGE_NAMES) as ExerciseHistoryTab[]).map((t) => (
              <TabsTrigger key={t} value={t} className="flex-none gap-1.5 px-3 py-2.5 font-extrabold">
                {PAGE_NAMES[t]}
                <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-field px-1.5 text-[0.6875rem] font-extrabold text-foreground">
                  {counts ? counts[t] : '–'}
                </span>
              </TabsTrigger>
            ))}
          </TabsList>
          {(Object.keys(PAGE_NAMES) as ExerciseHistoryTab[]).map((t) => (
            <TabsContent key={t} value={t} className="min-h-0 overflow-y-auto px-[1.375rem] pt-4 pb-[1.375rem]">
              {t !== tab ? null : result.isError ? (
                <ErrorState title="We could not load the history">
                  <Button variant="outline" size="sm" className="mt-2" onClick={() => void result.refetch()}>
                    Retry
                  </Button>
                </ErrorState>
              ) : waiting ? (
                <div role="status" aria-live="polite" className="flex flex-col gap-2.5">
                  <span className="sr-only">Loading history</span>
                  <Skeleton className="h-20" />
                  <Skeleton className="h-20" />
                </div>
              ) : shown === 0 ? (
                <div className="flex flex-col gap-1.5 rounded-2xl border-[1.5px] border-dashed border-border p-5">
                  <b>{typed ? `No matches for “${typed}”` : `${clientName} has not logged any workouts yet`}</b>
                  <p className="m-0 text-sm text-muted-foreground">
                    {typed
                      ? exact
                        ? 'Exact match is on. Turn it off to find close matches and typos.'
                        : 'Try fewer letters, or another name for the exercise.'
                      : 'What the client logs in the app will show up here.'}
                  </p>
                </div>
              ) : (
                <div className="flex flex-col gap-2.5">
                  {t === 'exercises' ? exercises.map((e, i) => <ExerciseCard key={`${e.day}-${e.name}-${i}`} item={e} unit={unit} />) : null}
                  {t === 'workouts' ? workouts.map((w, i) => <WorkoutCard key={`${w.day}-${i}`} item={w} />) : null}
                  {t === 'metrics' ? metrics.map((m) => <MetricCard key={m.name} item={m} unit={unit} />) : null}
                  {result.hasNextPage ? (
                    <Button
                      variant="outline"
                      size="sm"
                      className="self-center"
                      disabled={result.isFetchingNextPage}
                      onClick={() => void result.fetchNextPage()}
                    >
                      {result.isFetchingNextPage ? 'Loading…' : 'Show more'}
                    </Button>
                  ) : null}
                </div>
              )}
            </TabsContent>
          ))}
        </Tabs>
      </DialogContent>
    </Dialog>
  )
}
