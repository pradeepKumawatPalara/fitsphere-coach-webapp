import { useQuery } from '@tanstack/react-query'
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  History,
  Link2,
  MoveRight,
  Pencil,
  Send,
  Trash2,
  Undo2,
  X,
} from 'lucide-react'
import { useState } from 'react'

import { ErrorState } from '@/components/page-states'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { useSettings } from '@/features/app/queries'
import { useClient } from '@/features/clients/client-queries'
import { durationText, prescriptionText, weightIn } from '@/features/workouts/prescription'
import type {
  CalendarActivity,
  ConversationReaction,
  ReactionKind,
  CalendarItem,
  CalendarTraining,
  WorkoutContent,
  WorkoutExercise,
  WorkoutResults,
} from '@/lib/api'
import { cn } from '@/lib/utils'
import { useCalendarActions } from './calendar-actions-context'
import { dayDiff, mondayOf } from './calendar-weeks'
import { EntryDayDialog } from './entry-menu'
import { ExerciseHistoryDialog } from './exercise-history-dialog'
import { loggedSetText, pairExercises, type LoggedExercise } from './workout-results'
import { useConversation, useConversationActions } from './conversation-queries'
import { REACTIONS } from './reaction-kinds'
import { ReactionBar, WorkoutConversation } from './workout-conversation'

// The read-only workout drawer (task D07.1, board "02c · Clicking a workout opens a side drawer over the calendar"):
// header (close, date and client, previous and next workout, title, status, Edit, Copy, Move, Delete), then the
// coach's note, the warm-up, each exercise with the plan and the sets the client logged against it, the client's
// own note, and the cool-down. It only reads: the workout is edited in the add/edit drawer (Edit closes this one and
// opens that one). The conversation, reactions and composer at the foot are workout-conversation.tsx (D07.2). Not here yet:
// the client's video is not in the data the phone sends yet.

const longDate = (day: string) =>
  new Date(`${day}T00:00:00Z`)
    .toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' })
    .replace(',', '')

/** What a card in the calendar knows, from a freshly read item (for a link to a workout that is not on screen). */
const activityOf = (item: CalendarItem): CalendarActivity => ({
  id: item.id,
  day: item.day,
  type: 'workout',
  position: item.position,
  title: item.title,
  status: item.status,
  movedFromDay: null,
  coachNote: item.content.coachNote,
  trainingId: null,
  commentCount: 0,
  state: item.state,
  exercises: [],
})

export function StatusPill({ status, minutes }: { status: CalendarItem['status']; minutes: number | null }) {
  const base = 'inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 text-xs font-extrabold'
  if (status === 'done')
    return (
      <span className={cn(base, 'bg-success-soft text-success')}>
        <Check className="size-3.5" aria-hidden="true" />
        Done{minutes ? ` · ${minutes} min` : ''}
      </span>
    )
  if (status === 'missed')
    return (
      <span className={cn(base, 'bg-danger-soft text-danger-text')}>
        <X className="size-3.5" aria-hidden="true" />
        Missed
      </span>
    )
  return <span className={cn(base, 'bg-field text-muted-foreground')}>Planned</span>
}

function Letter({ label }: { label: string }) {
  const tone = label.startsWith('B')
    ? 'bg-av-cyan text-av-cyan-ink'
    : label.startsWith('C')
      ? 'bg-av-purple text-av-purple-ink'
      : 'bg-av-pink text-av-pink-ink'
  return (
    <span
      className={cn(
        'flex h-[1.375rem] min-w-[1.625rem] flex-none items-center justify-center rounded-md px-1 text-[0.6875rem] font-extrabold',
        tone,
      )}
    >
      {label}
    </span>
  )
}

/** One planned set as the coach entered it: "20 × 8", "8", "45 s". "—" when the set has no reps or time. */
function plannedSetText(set: WorkoutExercise['sets'][number] | undefined, unit: 'kg' | 'lb'): string {
  if (!set) return '—'
  const weight = set.weightGrams === null ? null : weightIn(set.weightGrams, unit)
  const amount =
    set.reps !== null ? String(set.reps) : set.durationSeconds !== null ? durationText(set.durationSeconds) : null
  if (amount === null) return weight === null ? '—' : `${weight} ${unit}`
  return weight === null ? amount : `${weight} × ${amount}`
}

function SetCells({
  plan,
  logged,
  unit,
  hasLog,
}: {
  plan: WorkoutExercise['sets']
  logged: LoggedExercise['sets']
  unit: 'kg' | 'lb'
  hasLog: boolean
}) {
  const count = Math.max(plan.length, logged.length)
  if (count === 0) return null
  return (
    // The board lays the sets out in one row: 4 sets in 4 columns, 3 in 3; more than 4 wrap onto the next row.
    <ol
      className="m-0 grid list-none gap-1.5 p-0"
      style={{ gridTemplateColumns: `repeat(${Math.min(count, 4)}, minmax(0, 1fr))` }}
    >
      {Array.from({ length: count }, (_, i) => {
        // A set the client did not log shows the coach's planned value, muted, so the cell is never empty.
        const loggedText = hasLog ? loggedSetText(logged[i], unit) : '—'
        const isPlanned = loggedText === '—'
        const text = isPlanned ? plannedSetText(plan[i], unit) : loggedText
        return (
          <li
            key={i}
            className={cn(
              'rounded-[0.625rem] bg-field px-2.5 py-2 text-[0.8125rem] font-extrabold',
              (isPlanned || text === '—') && 'text-muted-foreground',
            )}
          >
            <span className="block text-[0.625rem] tracking-wider text-muted-foreground">SET {i + 1}</span>
            <span className="sr-only">{isPlanned ? 'planned, not logged: ' : ''}</span>
            {text}
          </li>
        )
      })}
    </ol>
  )
}

/** The phone's mark for an exercise (Complete or Skipped), in words as well as colour. */
function MarkPill({ mark }: { mark: 'complete' | 'skipped' }) {
  const base = 'inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 text-xs font-extrabold'
  return mark === 'complete' ? (
    <span className={cn(base, 'bg-success-soft text-success')}>
      <Check className="size-3.5" aria-hidden="true" />
      Complete
    </span>
  ) : (
    <span className={cn(base, 'bg-field text-muted-foreground')}>Skipped</span>
  )
}

type PhoneMark = { id?: string; mark: 'complete' | 'skipped' | null; comment: string | null; photoIds?: string[] }

/** One photo the client attached: a small thumbnail that opens the full photo in a new tab. The link is asked for when it is shown and lasts about five minutes. */
function PhotoThumb({ itemId, mediaId, label }: { itemId: string; mediaId: string; label: string }) {
  const { readPhoto } = useCalendarActions()
  const link = useQuery({
    queryKey: ['calendar-photo', itemId, mediaId],
    queryFn: () => readPhoto(itemId, mediaId),
    staleTime: 4 * 60 * 1000,
    gcTime: 4 * 60 * 1000,
    retry: false,
  })
  if (link.isPending) return <Skeleton className="size-16 rounded-[0.625rem]" />
  if (link.isError)
    return (
      <span className="flex size-16 items-center justify-center rounded-[0.625rem] bg-field p-1 text-center text-[0.625rem] text-muted-foreground">
        Photo not available
      </span>
    )
  return (
    <a
      href={link.data.photoUrl}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Open ${label}`}
      className="block size-16 overflow-hidden rounded-[0.625rem] bg-field focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      <img src={link.data.thumbnailUrl} alt={label} loading="lazy" className="size-full object-cover" />
    </a>
  )
}

/** The reactions already given to one exercise, as small chips under the client's comment: "❤ 1 · Neha". */
function ReactionChips({ reactions }: { reactions: ConversationReaction[] }) {
  const given = reactions.filter((r) => r.count > 0)
  if (given.length === 0) return null
  return (
    <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0" aria-label="Reactions">
      {given.map((r) => {
        const meta = REACTIONS.find((x) => x.kind === r.reaction)
        if (!meta) return null
        const who = [...(r.fromClient ? ['the client'] : []), ...r.names].join(', ')
        return (
          <li
            key={r.reaction}
            className="inline-flex h-[1.625rem] items-center gap-1 rounded-full border border-border px-2 text-xs font-extrabold"
          >
            <meta.Icon className="size-[0.8125rem]" aria-hidden="true" />
            <span className="sr-only">{meta.label}, </span>
            {r.count}
            {who ? <span className="sr-only"> from {who}</span> : null}
            {r.names.length > 0 ? <span aria-hidden="true">· {r.names.join(', ')}</span> : null}
          </li>
        )
      })}
    </ul>
  )
}

function ExerciseBlock({
  exercise,
  next,
  logged,
  phone,
  itemId,
  hasLog,
  unit,
  clientName,
  onHistory,
  reactions,
  reactBusy,
  onReact,
}: {
  exercise: WorkoutExercise
  next: WorkoutExercise | undefined
  logged: LoggedExercise | null
  /** What the client marked on the phone for this exercise, or null. */
  phone: PhoneMark | null
  /** The calendar workout this exercise belongs to (photo links are asked for against it). */
  itemId: string
  hasLog: boolean
  unit: 'kg' | 'lb'
  clientName: string
  onHistory: (name: string) => void
  /** The six reactions on this exercise (undefined = none yet). */
  reactions: ConversationReaction[] | undefined
  reactBusy: boolean
  onReact: (exerciseId: string, kind: ReactionKind) => void
}) {
  const planned = exercise.sets.length
  const hasComment = Boolean(logged?.note || phone?.comment || (phone?.photoIds && phone.photoIds.length > 0))
  // The coach reacts to what the client left (comment or photo); the reaction hangs on the exercise's own id.
  const reactId = hasComment ? phone?.id : undefined
  const done = logged ? logged.sets.length : 0
  const plan = prescriptionText(exercise.sets, {
    unit,
    perSide: exercise.perSide,
    logType: exercise.exercise.logType,
  })
  return (
    <li className="group relative flex flex-col gap-2.5 border-t border-border py-3.5">
      <div className="flex items-center gap-2.5">
        <Letter label={exercise.label} />
        <div className="min-w-0 flex-1">
          <b className="text-[0.9375rem] break-words">{exercise.exercise.name}</b>
          <p className="m-0 text-xs text-muted-foreground">
            {plan || 'No sets planned'}
            {exercise.supersetWithNext && next ? ` · superset with ${next.label}` : ''}
          </p>
        </div>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`History of ${exercise.exercise.name}`}
          onClick={() => onHistory(exercise.exercise.name)}
        >
          <History aria-hidden="true" />
        </Button>
        {phone?.mark ? <MarkPill mark={phone.mark} /> : null}
        {hasLog && planned > 0 ? (
          done >= planned ? (
            <span
              role="img"
              aria-label="All sets done"
              className="flex size-6 flex-none items-center justify-center rounded-full bg-success text-white"
            >
              <Check className="size-3.5" strokeWidth={3.4} aria-hidden="true" />
            </span>
          ) : (
            <span className="text-xs font-extrabold text-danger-text">
              {done} of {planned} sets
            </span>
          )
        ) : null}
      </div>
      <SetCells plan={exercise.sets} logged={logged?.sets ?? []} unit={unit} hasLog={hasLog} />
      {exercise.note ? (
        <p className="m-0 text-xs text-muted-foreground">
          <b className="text-foreground">Coach:</b> {exercise.note}
        </p>
      ) : null}
      {logged?.note || phone?.comment ? (
        <p className="m-0 rounded-[0.625rem] bg-field px-2.5 py-2 text-[0.8125rem]">
          <b>{clientName}:</b> {logged?.note ?? phone?.comment}
        </p>
      ) : null}
      {phone?.photoIds && phone.photoIds.length > 0 ? (
        <ul className="m-0 flex list-none flex-wrap gap-2 p-0" aria-label={`Photos from ${clientName}`}>
          {phone.photoIds.map((mediaId, i) => (
            <li key={mediaId}>
              <PhotoThumb
                itemId={itemId}
                mediaId={mediaId}
                label={`Photo ${i + 1} from ${clientName}, ${exercise.exercise.name}`}
              />
            </li>
          ))}
        </ul>
      ) : null}
      {reactions ? <ReactionChips reactions={reactions} /> : null}
      {reactId ? (
        // As on the board: the bar floats at the right edge of the exercise and shows on hover or keyboard focus; on a
        // touch screen, where there is no hover, it is always shown.
        <div className="absolute top-[-1.125rem] right-0 z-10 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100">
          <ReactionBar
            reactions={reactions ?? []}
            busy={reactBusy}
            groupLabel={`React to ${exercise.exercise.name}`}
            onReact={(kind) => onReact(reactId, kind)}
          />
        </div>
      ) : null}
      {exercise.supersetWithNext && next ? (
        <div role="img" aria-label="Superset with next" className="-mb-1 flex justify-center text-muted-foreground">
          <Link2 className="size-3.5" aria-hidden="true" />
        </div>
      ) : null}
    </li>
  )
}

function Body({
  clientId,
  itemId,
  plan,
  results,
  unit,
  clientName,
  onHistory,
}: {
  clientId: string
  itemId: string
  plan: WorkoutContent
  results: WorkoutResults
  unit: 'kg' | 'lb'
  clientName: string
  onHistory: (name: string) => void
}) {
  const thread = useConversation(clientId, itemId)
  const { react } = useConversationActions(clientId, itemId)
  const byExercise = new Map(thread.data?.exerciseReactions.map((e) => [e.exerciseId, e.reactions]))
  const logged = results.logged
  const progress = results.progress ?? null
  // The phone's marks belong to the published exercises; the plan's letter (A1, B…) lines them up.
  const marks = new Map(progress?.exercises.map((e) => [`${e.label ?? ''}|${e.name.trim().toLowerCase()}`, e]))
  const { pairs, extra } = pairExercises(plan.exercises, logged?.exercises ?? [])
  return (
    <div className="flex flex-col gap-3 px-[1.375rem] py-4">
      {plan.coachNote ? (
        <div className="rounded-2xl bg-accent p-3">
          <p className="m-0 text-[0.6875rem] font-extrabold tracking-[0.075rem] text-accent-text uppercase">
            Coach's note
          </p>
          <p className="mt-0.5 mb-0 text-sm">{plan.coachNote}</p>
        </div>
      ) : null}
      {plan.warmup ? (
        <div className="rounded-xl bg-field px-3 py-2.5 text-[0.8125rem] text-muted-foreground">
          <b className="text-foreground">Warm-up</b> · {plan.warmup}
        </div>
      ) : null}
      {!logged && !progress ? (
        <p role="status" className="m-0 rounded-xl border border-dashed border-border px-3 py-2.5 text-[0.8125rem] text-muted-foreground">
          {clientName} has not logged this workout yet. The plan is shown below.
        </p>
      ) : null}
      {plan.exercises.length > 0 ? (
        <ul className="m-0 list-none p-0" aria-label="Exercises">
          {pairs.map((p, i) => (
            <ExerciseBlock
              key={`${p.plan.position}-${p.plan.label}`}
              exercise={p.plan}
              itemId={itemId}
              next={plan.exercises[i + 1]}
              logged={p.logged}
              phone={marks.get(`${p.plan.label}|${p.plan.exercise.name.trim().toLowerCase()}`) ?? null}
              hasLog={logged !== null}
              unit={unit}
              clientName={clientName}
              onHistory={onHistory}
              reactions={(() => {
                const id = marks.get(`${p.plan.label}|${p.plan.exercise.name.trim().toLowerCase()}`)?.id
                return id ? byExercise.get(id) : undefined
              })()}
              reactBusy={react.isPending}
              onReact={(exerciseId, reaction) => react.mutate({ reaction, exerciseId })}
            />
          ))}
        </ul>
      ) : (
        <p className="m-0 text-sm text-muted-foreground">This workout has no exercises yet.</p>
      )}
      {extra.length > 0 ? (
        <section aria-label="Added by the client" className="flex flex-col gap-1">
          <p className="m-0 text-[0.6875rem] font-extrabold tracking-[0.075rem] text-muted-foreground uppercase">
            Added by {clientName}
          </p>
          <ul className="m-0 list-none p-0">
            {extra.map((e, i) => (
              <li key={`${e.name}-${i}`} className="flex flex-col gap-2.5 border-t border-border py-3.5">
                <span className="flex items-center gap-2.5">
                  <b className="min-w-0 flex-1 text-[0.9375rem] break-words">{e.name}</b>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`History of ${e.name}`}
                    onClick={() => onHistory(e.name)}
                  >
                    <History aria-hidden="true" />
                  </Button>
                </span>
                <SetCells plan={[]} logged={e.sets} unit={unit} hasLog />
                {e.note ? (
                  <p className="m-0 rounded-[0.625rem] bg-field px-2.5 py-2 text-[0.8125rem]">
                    <b>{clientName}:</b> {e.note}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {plan.cooldown ? (
        <div className="rounded-xl bg-field px-3 py-2.5 text-[0.8125rem] text-muted-foreground">
          <b className="text-foreground">Cool-down</b> · {plan.cooldown}
        </div>
      ) : null}
    </div>
  )
}

function DrawerSkeleton() {
  return (
    <div role="status" aria-live="polite" className="flex flex-col gap-3 px-[1.375rem] py-4">
      <span className="sr-only">Loading workout</span>
      <Skeleton className="h-16" />
      <Skeleton className="h-28" />
      <Skeleton className="h-28" />
    </div>
  )
}

export function WorkoutResultsDrawer({
  clientId,
  activities,
  trainings,
}: {
  clientId: string
  activities: CalendarActivity[]
  trainings: CalendarTraining[]
}) {
  const { resultsId, openResults, closeResults, readItem, readResults, openWorkout, copy, remove, publish, discard } =
    useCalendarActions()
  const settings = useSettings()
  const client = useClient(clientId)
  const [moving, setMoving] = useState<CalendarActivity | null>(null)
  // the exercise whose history is open (its name is typed into the search), or null
  const [history, setHistory] = useState<string | null>(null)
  const id = resultsId
  const unit = settings.data?.weightUnit ?? 'kg'
  const clientName = client.data?.client.name ?? 'The client'

  // Read fresh every time the drawer opens: the client may have logged more since the calendar was loaded.
  const item = useQuery({
    queryKey: ['calendar-results-item', id],
    queryFn: () => readItem(id as string),
    enabled: id !== null,
    staleTime: 0,
    gcTime: 0,
  })
  const results = useQuery({
    queryKey: ['calendar-results', id],
    queryFn: () => readResults(id as string),
    enabled: id !== null,
    staleTime: 0,
    gcTime: 0,
  })

  const workouts = activities
    .filter((a) => a.type === 'workout')
    .sort((a, b) => a.day.localeCompare(b.day) || a.position - b.position)
  const at = workouts.findIndex((a) => a.id === id)
  const previous = at > 0 ? workouts[at - 1] : undefined
  const following = at >= 0 ? workouts[at + 1] : undefined
  const loaded = at >= 0 ? workouts[at] : undefined

  const data = item.data
  const activity = loaded ?? (data ? activityOf(data) : undefined)
  const title = data?.title ?? loaded?.title ?? 'Workout'
  const training = loaded?.trainingId ? trainings.find((t) => t.id === loaded.trainingId) : undefined
  const weekOf = training && activity ? Math.floor(dayDiff(mondayOf(activity.day), mondayOf(training.startDate)) / 7) + 1 : null
  // The time counted: from the log the client made, else from the phone's timer on a coach workout.
  const counted = results.data?.logged?.durationSeconds ?? results.data?.progress?.timerSeconds ?? null
  const minutes = counted ? Math.round(counted / 60) : null
  const finished = data?.status === 'done'

  function edit() {
    if (!activity) return
    closeResults()
    openWorkout({ kind: 'edit', activity })
  }

  // Publish and Discard act on what the server says the state is now, not on the card that opened the drawer.
  async function publishNow() {
    if (!activity || !data) return
    if (await publish({ ...activity, state: data.state })) void item.refetch()
  }
  async function discardNow() {
    if (!activity || !data) return
    if (await discard({ ...activity, state: data.state })) void item.refetch()
  }

  return (
    <>
      <Sheet open={id !== null} onOpenChange={(open) => !open && closeResults()}>
        <SheetContent
          side="right"
          showCloseButton={false}
          className="w-full gap-0 overflow-y-auto p-0 sm:max-w-[38.75rem] data-[side=right]:sm:max-w-[38.75rem]"
        >
          <div className="flex flex-col gap-2.5 border-b border-border px-[1.375rem] py-[1.125rem]">
            <div className="flex items-center gap-1.5">
              <Button variant="outline" size="icon" aria-label="Close" onClick={closeResults}>
                <X aria-hidden="true" />
              </Button>
              <span className="flex-1 text-[0.8125rem] font-bold text-muted-foreground">
                {activity ? `${longDate(activity.day)} · ${clientName}` : ''}
              </span>
              <Button
                variant="outline"
                size="icon"
                aria-label="Previous workout"
                disabled={!previous}
                onClick={() => previous && openResults(previous.id)}
              >
                <ChevronLeft aria-hidden="true" />
              </Button>
              <Button
                variant="outline"
                size="icon"
                aria-label="Next workout"
                disabled={!following}
                onClick={() => following && openResults(following.id)}
              >
                <ChevronRight aria-hidden="true" />
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <SheetTitle className="m-0 min-w-0 flex-1 text-[1.75rem] leading-8 font-extrabold tracking-tight break-words">
                {title}
              </SheetTitle>
              {data ? <StatusPill status={data.status} minutes={minutes} /> : null}
              {data && data.state !== 'published' ? (
                <span className="inline-flex h-6 items-center rounded-full border border-dashed border-border px-2 text-xs font-extrabold text-muted-foreground">
                  {data.state === 'draft' ? 'Draft' : 'Unpublished changes'}
                </span>
              ) : null}
            </div>
            <SheetDescription className="m-0 text-[0.8125rem]">
              {weekOf && training
                ? `Week ${weekOf} of ${training.programName}`
                : 'What the client did, set by set, against your plan.'}
            </SheetDescription>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" disabled={!activity} onClick={edit}>
                <Pencil aria-hidden="true" /> Edit
              </Button>
              {data && data.state !== 'published' ? (
                <Button size="sm" onClick={() => void publishNow()}>
                  <Send aria-hidden="true" /> {data.state === 'draft' ? 'Publish' : 'Publish changes'}
                </Button>
              ) : null}
              {data?.state === 'changed' ? (
                <Button variant="outline" size="sm" onClick={() => void discardNow()}>
                  <Undo2 aria-hidden="true" /> Discard changes
                </Button>
              ) : null}
              <Button variant="outline" size="sm" disabled={!activity} onClick={() => activity && copy(activity)}>
                <Copy aria-hidden="true" /> Copy
              </Button>
              {finished ? null : (
                <>
                  <Button variant="outline" size="sm" disabled={!activity} onClick={() => activity && setMoving(activity)}>
                    <MoveRight aria-hidden="true" /> Move
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={!activity}
                    onClick={() => {
                      if (!activity) return
                      closeResults()
                      remove(activity)
                    }}
                  >
                    <Trash2 aria-hidden="true" /> Delete
                  </Button>
                </>
              )}
            </div>
          </div>

          {item.isError || results.isError ? (
            <div className="px-[1.375rem] py-4">
              <ErrorState title="We could not load this workout">
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-2"
                  onClick={() => {
                    void item.refetch()
                    void results.refetch()
                  }}
                >
                  Retry
                </Button>
              </ErrorState>
            </div>
          ) : item.data && results.data ? (
            item.data.content.kind === 'workout' ? (
              <Body
                clientId={clientId}
                itemId={item.data.id}
                plan={item.data.content}
                results={results.data}
                unit={unit}
                clientName={clientName}
                onHistory={setHistory}
              />
            ) : (
              <p className="m-0 px-[1.375rem] py-4 text-sm text-muted-foreground">This is a rest day.</p>
            )
          ) : (
            <DrawerSkeleton />
          )}
          {id !== null && item.data?.content.kind === 'workout' ? (
            <WorkoutConversation key={id} clientId={clientId} id={id} clientName={clientName} />
          ) : null}
        </SheetContent>
      </Sheet>
      {history !== null ? (
        <ExerciseHistoryDialog
          clientId={clientId}
          clientName={clientName}
          unit={unit}
          initialQuery={history}
          onClose={() => setHistory(null)}
        />
      ) : null}
      {moving ? (
        <EntryDayDialog
          activity={moving}
          mode="move"
          onClose={() => {
            setMoving(null)
            void item.refetch() // the date in the header may have changed
          }}
        />
      ) : null}
    </>
  )
}
