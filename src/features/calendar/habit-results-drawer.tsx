import { useQuery } from '@tanstack/react-query'
import { CalendarArrowUp, CopyPlus, Pencil, Trash2 } from 'lucide-react'
import { useState } from 'react'

import { ErrorState } from '@/components/page-states'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { useApi } from '@/features/auth/auth-context'
import type { HabitsRange, HabitStatus } from '@/lib/api'
import { cn } from '@/lib/utils'
import { dayName, dayNumber, WEEKDAYS } from './calendar-weeks'
import { clockText, habitLine, loggedText, trim } from './habit-blocks'
import { HabitDialog, type HabitDialogMode } from './habit-dialogs'
import { look, STATUS } from './habit-look'
import { chartScale, resultsOf, resultsRange } from './habit-results'
import { useHabits, type HabitResultsTarget } from './habits-context'

// The results drawer of one habit (board "02g · Habit", D08.2, CW-D-42): what the coach sees after clicking a habit on
// the calendar. The shell is the other drawers' (a side sheet over the calendar). It is read-only apart from the
// actions at the top: Edit (opens the assign drawer filled in), Copy to…, Move to… and Delete, which ask the same way
// as on the card. The numbers come from the days the habits API already returns for the habit (habit-results.ts).

const pillBase =
  'inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 text-xs font-extrabold'

function StatusPill({ status }: { status: HabitStatus }) {
  const s = STATUS[status]
  const Icon = s.icon
  return (
    <span className={cn(pillBase, s.pill)}>
      {Icon ? <Icon className="size-3.5" aria-hidden="true" /> : null}
      {s.label}
    </span>
  )
}

const label = 'text-[0.6875rem] font-extrabold uppercase tracking-wider text-muted-foreground'

function Dot({ status }: { status: HabitStatus | null }) {
  const Icon = status ? STATUS[status].icon : null
  const tone =
    status === 'met'
      ? 'border-metric-touchpoints bg-success-soft text-success'
      : status === 'under' || status === 'over' || status === 'missed'
        ? 'border-danger-text bg-danger-soft text-danger-text'
        : status === 'due'
          ? 'border-2 border-primary text-accent-text'
          : status === 'planned'
            ? 'border-border text-muted-foreground'
            : 'border-dashed border-border text-muted-foreground'
  return (
    <span
      className={cn('flex size-[2.375rem] items-center justify-center rounded-full border-[1.5px]', tone)}
      aria-hidden="true"
    >
      {Icon ? <Icon className="size-4" /> : status === null ? '–' : null}
    </span>
  )
}

function Body({ target }: { target: HabitResultsTarget }) {
  const { clientId, today, openHabit, closeResults } = useHabits()
  const api = useApi()
  const [dialog, setDialog] = useState<HabitDialogMode | null>(null)
  const { habit, day } = target
  const now = today ?? day
  const range = resultsRange(day, now)
  const query = useQuery({
    // under the habits key, so a save, a move or a delete reads these days again
    queryKey: ['habits', clientId, 'results', habit.id, range.from, range.to],
    queryFn: () =>
      api.get<HabitsRange>(`/v1/coach/clients/${clientId}/habits?from=${range.from}&to=${range.to}`),
  })
  const { Icon, tone } = look(habit)

  if (query.isPending)
    return (
      <div role="status" aria-live="polite" className="mt-4 space-y-3">
        <span className="sr-only">Loading results</span>
        <Skeleton className="h-16" />
        <Skeleton className="h-20" />
        <Skeleton className="h-32" />
      </div>
    )
  if (query.isError)
    return (
      <ErrorState title="We could not load the results">
        <Button variant="outline" size="sm" className="mt-2" onClick={() => void query.refetch()}>
          Retry
        </Button>
      </ErrorState>
    )

  const r = resultsOf(query.data.entries, habit, day, query.data.today)
  const scale = chartScale(habit, r.last30)
  const opened = query.data.entries.find((e) => e.habitId === habit.id && e.day === day)
  return (
    <div className="mt-4 grid gap-4">
      <div className="flex flex-wrap items-center gap-2.5">
        <span
          className={cn('flex size-10 flex-none items-center justify-center rounded-xl', tone)}
          aria-hidden="true"
        >
          <Icon className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <b className="block text-base">{dayName(day)}</b>
          <span className="text-xs text-muted-foreground">
            {habitLine(habit)}
            {habit.reminderTime ? ` · reminder ${clockText(habit.reminderTime)}` : ''}
          </span>
        </div>
        {opened ? <StatusPill status={opened.status} /> : null}
      </div>

      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            closeResults()
            openHabit({ kind: 'edit', habit })
          }}
        >
          <Pencil aria-hidden="true" /> Edit
        </Button>
        <Button variant="outline" size="sm" onClick={() => setDialog('copy')}>
          <CopyPlus aria-hidden="true" /> Copy to…
        </Button>
        <Button variant="outline" size="sm" onClick={() => setDialog('move')}>
          <CalendarArrowUp aria-hidden="true" /> Move to…
        </Button>
        <Button variant="outline" size="sm" onClick={() => setDialog('delete')}>
          <Trash2 aria-hidden="true" /> Delete
        </Button>
      </div>
      {dialog ? <HabitDialog habit={habit} day={day} mode={dialog} onClose={() => setDialog(null)} /> : null}

      {habit.note ? (
        <div className="rounded-2xl bg-accent px-3.5 py-3">
          <p className={cn(label, 'text-accent-text')}>Note for the client</p>
          <p className="mt-1 text-sm">{habit.note}</p>
        </div>
      ) : null}

      <section aria-label="This week" className="grid gap-2">
        <h3 className={label}>This week</h3>
        <ul className="m-0 grid list-none grid-cols-7 gap-1 p-0">
          {r.week.map((w, i) => {
            const status = w.entry?.status ?? null
            const text = w.entry ? STATUS[w.entry.status].label : 'Off day'
            const value = w.entry?.value ?? null
            return (
              <li
                key={w.day}
                aria-label={`${dayName(w.day)}: ${text}${value !== null ? `, ${loggedText(habit, value)}` : ''}`}
                className={cn(
                  'flex min-w-0 flex-col items-center gap-1 rounded-2xl pt-1.5 pb-1',
                  w.day === day ? 'bg-accent' : '',
                )}
              >
                <span className="text-[0.625rem] font-extrabold tracking-widest text-muted-foreground">
                  {WEEKDAYS[i]} {dayNumber(w.day)}
                </span>
                <Dot status={status} />
                <small className="min-h-3.5 text-center text-[0.6875rem] font-bold text-muted-foreground">
                  {value !== null ? trim(value) : status === null ? 'Off' : ''}
                </small>
              </li>
            )
          })}
        </ul>
      </section>

      <div className="grid grid-cols-3 gap-2.5">
        <Stat value={r.weekScored === 0 ? '–' : `${r.weekMet} of ${r.weekScored}`} caption="This week" />
        <Stat value={r.run === 1 ? '1 day' : `${r.run} days`} caption="Current run" />
        <Stat
          value={r.last30Scored === 0 ? '–' : `${r.last30Met} of ${r.last30Scored}`}
          caption="Last 30 days"
        />
      </div>

      {r.last30.length > 0 ? (
        <section aria-label="Last 30 days" className="grid gap-2">
          <h3 className={label}>Last 30 days</h3>
          <div
            role="img"
            aria-label={`${habit.name} over the last 30 days: ${r.last30Met} of ${r.last30Scored} days met, target ${habit.metMin} to ${habit.metMax} ${habit.unit}`}
            className="relative flex h-[7.5rem] items-end gap-[3px] border-b border-border"
          >
            <span
              aria-hidden="true"
              className="absolute right-0 left-0 border-y-[1.5px] border-dashed border-muted-foreground bg-foreground/5"
              style={{ bottom: `${scale.bandBottom}%`, height: `${scale.bandHeight}%` }}
            />
            {r.last30.map((e) => (
              <i
                key={e.day}
                title={`${dayName(e.day)}: ${STATUS[e.status].label}${e.value !== null ? `, ${loggedText(habit, e.value)}` : ''}`}
                className={cn(
                  'relative block min-w-0 flex-1 rounded-t-[3px]',
                  e.status === 'met'
                    ? 'bg-metric-touchpoints'
                    : e.status === 'due' || e.status === 'planned'
                      ? 'bg-border'
                      : 'bg-danger-text',
                )}
                style={{ height: `${e.value === null ? 5 : scale.pct(e.value)}%` }}
              />
            ))}
          </div>
          <p className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[0.6875rem] font-bold text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <i className="inline-block size-2.5 rounded-[3px] bg-metric-touchpoints" /> Met
            </span>
            <span className="inline-flex items-center gap-1.5">
              <i className="inline-block size-2.5 rounded-[3px] bg-danger-text" /> Under, over or not logged
            </span>
            <span>
              Target {habit.metMin} to {habit.metMax} {habit.unit}
            </span>
          </p>
        </section>
      ) : null}

      <section aria-label="What the client logged" className="grid gap-0">
        <h3 className={cn(label, 'mb-1')}>What the client logged</h3>
        {r.logged.length === 0 ? (
          <p className="border-t border-border py-3 text-sm text-muted-foreground">Nothing logged yet.</p>
        ) : (
          <ul className="m-0 list-none p-0">
            {r.logged.slice(0, 7).map((e) => (
              <li key={e.day} className="flex items-center gap-2.5 border-t border-border py-2.5">
                <div className="min-w-0 flex-1">
                  <b className="text-sm">{dayName(e.day)}</b>
                  <br />
                  <span className="text-xs text-muted-foreground">
                    {e.value !== null ? loggedText(habit, e.value) : ''}
                  </span>
                </div>
                <StatusPill status={e.status} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

function Stat({ value, caption }: { value: string; caption: string }) {
  return (
    <div className="min-w-0 rounded-2xl bg-field px-3 py-2.5">
      <b className="block text-xl tracking-tight">{value}</b>
      <span className="text-[0.6875rem] font-bold tracking-wide text-muted-foreground uppercase">
        {caption}
      </span>
    </div>
  )
}

export function HabitResultsDrawer() {
  const { results: target, closeResults } = useHabits()
  return (
    <Sheet open={target !== null} onOpenChange={(open) => !open && closeResults()}>
      <SheetContent
        side="right"
        className="w-full overflow-y-auto p-5 sm:max-w-[38.75rem] data-[side=right]:sm:max-w-[38.75rem]"
      >
        <SheetHeader className="p-0">
          <SheetTitle>{target ? `${target.habit.name} results` : 'Habit results'}</SheetTitle>
          <SheetDescription>
            {target
              ? `How ${target.habit.name} is going: this week, the last 30 days and what the client logged.`
              : ''}
          </SheetDescription>
        </SheetHeader>
        {target ? <Body key={`${target.habit.id}-${target.day}`} target={target} /> : null}
      </SheetContent>
    </Sheet>
  )
}
