import { Check, Clock, Copy, Link2, ListChecks, MessageCircle, MoreHorizontal, X } from 'lucide-react'
import { useState } from 'react'

import { cn } from '@/lib/utils'
import type { CalendarActivity, CalendarExercise } from '@/lib/api'
import { addDays, dayName, dayNumber, monthMark, type WeekDay } from './calendar-weeks'
import { exerciseDetail, shownStatus } from './calendar-weeks'
import { useCalendarActions } from './calendar-actions-context'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { DayAddMenu } from './day-add-menu'
import { EntryForm } from './entry-form'
import { EntryMenu } from './entry-menu'
import { HabitCard } from './habit-card'
import { useHabits } from './habits-context'
import { PickDayDialog } from './pick-day-dialog'
import { PlanNoteTag } from './plan-note-tag'

// One day of the client calendar and the cards in it (board "02a · Client calendar | 2"), with the add menu of
// board "02d · Adding to an empty day" and the toolbar of each card (task D06.3).

const letterTone = (label: string | null): string => {
  const first = (label ?? 'A').charAt(0).toUpperCase()
  if (first === 'B') return 'bg-av-cyan text-av-cyan-ink'
  if (first === 'C') return 'bg-av-purple text-av-purple-ink'
  return 'bg-av-pink text-av-pink-ink'
}

/** Draft or unpublished changes, in words: colour is never the only signal. */
function StatePill({ activity }: { activity: CalendarActivity }) {
  if (activity.state === 'published') return null
  return (
    <span className="inline-flex h-6 shrink-0 items-center whitespace-nowrap rounded-full border border-dashed border-border bg-card px-2 text-xs font-extrabold text-muted-foreground">
      {activity.state === 'draft' ? 'Draft' : 'Unpublished changes'}
    </span>
  )
}

function StatusPill({
  activity,
  isToday,
  isPast,
}: {
  activity: CalendarActivity
  isToday: boolean
  isPast: boolean
}) {
  const status = shownStatus(activity, isPast)
  // Board "02a | 2": Done, Missed and Due today are an icon alone on the right of the title row; the word is in the
  // tooltip and the label for screen readers. Only Planned is a text pill.
  if (status === 'done')
    return (
      <span
        role="img"
        aria-label="Done"
        title="Done"
        className="ml-auto inline-flex h-6 shrink-0 items-center rounded-full bg-success-soft px-2 text-success"
      >
        <Check className="size-3.5" strokeWidth={3} aria-hidden="true" />
      </span>
    )
  if (status === 'missed')
    return (
      <span
        role="img"
        aria-label="Missed"
        title="Missed"
        className="ml-auto inline-flex h-6 shrink-0 items-center rounded-full bg-danger-soft px-2 text-danger-text"
      >
        <X className="size-3.5" strokeWidth={3} aria-hidden="true" />
      </span>
    )
  if (isToday)
    return (
      <span
        role="img"
        aria-label="Due today"
        title="Due today"
        className="ml-auto inline-flex h-6 shrink-0 items-center rounded-full bg-accent px-2 text-accent-foreground"
      >
        <Clock className="size-3.5" strokeWidth={3} aria-hidden="true" />
      </span>
    )
  return (
    <span className="ml-auto inline-flex h-6 shrink-0 items-center whitespace-nowrap rounded-full bg-field px-2 text-xs font-extrabold text-muted-foreground">
      Planned
    </span>
  )
}

function Exercises({ exercises }: { exercises: CalendarExercise[] }) {
  return (
    <ul className="m-0 flex list-none flex-col gap-2 p-0">
      {exercises.map((e, i) => {
        const next = exercises[i + 1]
        const linked = e.supersetGroup !== null && next?.supersetGroup === e.supersetGroup
        return (
          <li key={e.id} className="flex flex-col gap-2">
            <div className="flex items-start gap-2 text-xs leading-4">
              <span
                className={cn(
                  'flex h-[1.375rem] w-[1.625rem] flex-none items-center justify-center rounded-md text-[0.6875rem] font-extrabold',
                  letterTone(e.label),
                )}
              >
                {e.label ?? '·'}
              </span>
              <span className="min-w-0">
                <b className="break-words">{e.name}</b>
                <br />
                <span className="text-muted-foreground">{exerciseDetail(e)}</span>
              </span>
            </div>
            {linked ? (
              <div
                className="-my-1 flex justify-center text-muted-foreground"
                role="img"
                aria-label="Superset with next"
              >
                <Link2 className="size-3.5" aria-hidden="true" />
              </div>
            ) : null}
          </li>
        )
      })}
    </ul>
  )
}

function ActivityCard({
  activity,
  isToday,
  isPast,
}: {
  activity: CalendarActivity
  isToday: boolean
  isPast: boolean
}) {
  const { edit, openWorkout, openResults, selecting, selected, toggle } = useCalendarActions()
  const [editing, setEditing] = useState(false)
  const label =
    activity.title ??
    (activity.type === 'rest'
      ? 'Rest day'
      : activity.type === 'meal'
        ? 'Meal'
        : activity.type === 'workout'
          ? 'Workout'
          : 'Target')
  // A rest day is a note, so it edits in place; a workout edits in the side drawer (see workout-drawer.tsx).
  if (editing && activity.type === 'rest')
    return (
      <EntryForm
        kind="rest"
        initial={{ title: activity.title ?? '', note: activity.coachNote ?? '' }}
        onSave={(v) => edit(activity.id, { coachNote: v.note || null })}
        onCancel={() => setEditing(false)}
      />
    )
  const menu = selecting ? (
    <label className="absolute top-2 right-2 z-[1] flex size-6 cursor-pointer items-center justify-center rounded-md has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50">
      <input
        type="checkbox"
        className="size-4 accent-primary"
        checked={selected.has(activity.id)}
        onChange={() => toggle(activity.id)}
        aria-label={`Select ${label}`}
      />
    </label>
  ) : (
    <EntryMenu
      activity={activity}
      label={label}
      onEdit={() =>
        activity.type === 'workout' ? openWorkout({ kind: 'edit', activity }) : setEditing(true)
      }
    />
  )
  if (activity.type === 'rest')
    return (
      <div className="group/entry relative flex flex-col gap-1.5 rounded-2xl border border-dashed border-border bg-transparent p-2.5">
        {menu}
        <div className="flex flex-wrap items-center gap-1.5 pr-7">
          <span className="inline-flex h-6 items-center self-start rounded-full bg-field px-2 text-xs font-extrabold text-muted-foreground">
            Rest day
          </span>
          <StatePill activity={activity} />
        </div>
        {(activity.title ?? activity.coachNote) ? (
          <span className="text-xs text-muted-foreground">{activity.title ?? activity.coachNote}</span>
        ) : null}
      </div>
    )

  const isWorkout = activity.type === 'workout'
  const heading = activity.title ?? (isWorkout ? 'Workout' : activity.type === 'meal' ? 'Meal' : 'Target')
  const shown = shownStatus(activity, isPast)
  const border =
    shown === 'done'
      ? 'border-metric-touchpoints'
      : shown === 'missed'
        ? 'border-[1.5px] border-danger-text'
        : 'border-border'
  return (
    <article
      className={cn(
        'group/entry relative flex flex-col gap-2 rounded-2xl border bg-background p-2.5',
        isWorkout && !selecting && 'cursor-pointer',
        border,
      )}
      aria-label={`${heading}, ${shown}`}
      // Clicking anywhere on a workout opens its page (board 02c); the name is a button for the keyboard, and the
      // card's own buttons (its menu, a checkbox) keep their own click.
      onClick={(event) => {
        if (!isWorkout || selecting) return
        if ((event.target as HTMLElement).closest('button, a, input, label, [role="menu"]')) return
        openResults(activity.id)
      }}
    >
      {menu}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {isWorkout ? null : (
          <span className="text-[0.625rem] font-extrabold uppercase tracking-wider text-muted-foreground">
            {activity.type === 'meal' ? 'Meal' : 'Target'}
          </span>
        )}
        {isWorkout && !selecting ? (
          // The workout's name opens its results drawer (board 02c); a button, so the keyboard can open it too.
          <button
            type="button"
            onClick={() => openResults(activity.id)}
            aria-label={`Open ${heading}`}
            className="min-w-0 rounded-sm pr-7 text-left text-[0.8125rem] font-bold break-words hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            {heading}
          </button>
        ) : (
          <b className="min-w-0 break-words pr-7 text-[0.8125rem]">{heading}</b>
        )}
        <StatePill activity={activity} />
        <StatusPill activity={activity} isToday={isToday} isPast={isPast} />
      </div>
      {activity.movedFromDay ? (
        <span className="text-xs text-muted-foreground">Moved from {dayName(activity.movedFromDay)}</span>
      ) : null}
      {activity.exercises.length > 0 ? <Exercises exercises={activity.exercises} /> : null}
      {activity.commentCount > 0 ? (
        <span className="flex items-center gap-1.5 border-t border-border pt-2 text-xs font-bold text-muted-foreground">
          <MessageCircle className="size-3.5" aria-hidden="true" />
          {activity.commentCount === 1 ? '1 comment' : `${activity.commentCount} comments`}
        </span>
      ) : null}
    </article>
  )
}

export function CalendarDay({ day }: { day: WeekDay }) {
  const { add, openWorkout, selecting, selectMany, copyDays } = useCalendarActions()
  const [adding, setAdding] = useState<'rest' | null>(null)
  const [copying, setCopying] = useState(false)
  const habits = useHabits().cellsFor(day.day)
  const mark = day.isToday ? 'TODAY' : monthMark(day.day)
  return (
    <div
      role="group"
      aria-label={dayName(day.day)}
      className={cn(
        'group/day flex min-h-44 min-w-0 flex-col overflow-hidden rounded-[1.125rem] border bg-card',
        day.isToday ? 'border-2 border-primary' : 'border-border',
      )}
    >
      <div
        className={cn(
          'flex min-h-10 items-center gap-2 border-b px-3 py-2',
          day.isToday ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-field',
          day.inPlan && !day.isToday ? 'shadow-[inset_0_-3px_0_var(--primary)]' : '',
        )}
      >
        <b
          className={cn(
            'text-lg font-extrabold tracking-tight',
            day.isPast && !day.isToday ? 'text-muted-foreground' : '',
          )}
        >
          {dayNumber(day.day)}
        </b>
        {mark ? (
          <span
            className={cn(
              'text-[0.625rem] font-extrabold tracking-widest',
              day.isToday ? '' : 'text-muted-foreground',
            )}
          >
            {mark}
          </span>
        ) : null}
        {day.planNote ? <PlanNoteTag note={day.planNote} today={day.isToday} /> : null}
        {day.activities.length > 0 && !selecting ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Actions for ${dayName(day.day)}`}
                className={cn(
                  day.planNote ? '' : 'ml-auto',
                  'size-7 opacity-0 transition-opacity group-focus-within/day:opacity-100 group-hover/day:opacity-100 pointer-coarse:opacity-100 data-[state=open]:opacity-100',
                )}
              >
                <MoreHorizontal aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => setCopying(true)}>
                <Copy aria-hidden="true" /> Copy day to…
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => selectMany(day.activities.map((a) => a.id))}>
                <ListChecks aria-hidden="true" /> Select all
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
      <div className="flex flex-1 flex-col gap-2 p-2.5">
        {day.activities.map((a) => (
          <ActivityCard key={a.id} activity={a} isToday={day.isToday} isPast={day.isPast} />
        ))}
        {habits.map((cell) => (
          <HabitCard key={cell.habit.id} cell={cell} />
        ))}
        {adding ? (
          <EntryForm
            kind={adding}
            onSave={(v) =>
              add({
                day: day.day,
                type: adding,
                ...(v.title ? { title: v.title } : {}),
                ...(v.note ? { coachNote: v.note } : {}),
              })
            }
            onCancel={() => setAdding(null)}
          />
        ) : selecting ? null : (
          <DayAddMenu
            day={day.day}
            empty={day.activities.length === 0 && habits.length === 0}
            onPick={(kind) =>
              kind === 'workout' ? openWorkout({ kind: 'new', day: day.day }) : setAdding('rest')
            }
          />
        )}
        {copying ? (
          <PickDayDialog
            title="Copy day to…"
            description={`Copy everything on ${dayName(day.day)} to another day. The new entries go after what is already there.`}
            initialDay={addDays(day.day, 1)}
            confirm="Copy"
            busyLabel="Copying…"
            onSubmit={(to) => copyDays(day.day, 1, to)}
            onClose={() => setCopying(false)}
          />
        ) : null}
      </div>
    </div>
  )
}
