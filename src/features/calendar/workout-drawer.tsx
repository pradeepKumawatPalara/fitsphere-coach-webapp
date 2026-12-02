import { useQuery } from '@tanstack/react-query'
import { X } from 'lucide-react'

import { ErrorState } from '@/components/page-states'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { useSettings } from '@/features/app/queries'
import { useMe } from '@/features/auth/use-me'
import { useClient } from '@/features/clients/client-queries'
import { WorkoutEditor } from '@/features/workouts/workout-editor'
import type { CalendarTraining, WorkoutInput } from '@/lib/api'
import { useCalendarActions, type WorkoutTarget } from './calendar-actions-context'
import { dayDiff, mondayOf } from './calendar-weeks'
import { StatusPill } from './workout-results-drawer'

// The add/edit workout drawer of the client calendar (task D06.2). Its shell is board "02c · Clicking a workout opens a
// side drawer over the calendar": close, date and client, the workout's title with its status, and the week of the
// program, over a body that here holds the editor. The editor itself (exercises, sets, supersets, reorder) is
// Developer 3's WorkoutEditor and is mounted as it is; this file loads the workout, builds the 02c shell around it and
// sends the result to the calendar API as one save (client-app contract C6). A new workout and an edit of a published
// one stay hidden from the client until Publish. Other screens (the program builder) keep their own panel.

const longDate = (day: string) =>
  new Date(`${day}T00:00:00Z`)
    .toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' })
    .replace(',', '')

const dashedPill =
  'inline-flex h-6 items-center rounded-full border border-dashed border-border px-2 text-xs font-extrabold text-muted-foreground'

function EditBody({ target }: { target: Extract<WorkoutTarget, { kind: 'edit' }> }) {
  const { readWorkout, saveWorkout, closeWorkout } = useCalendarActions()
  const settings = useSettings()
  const me = useMe()
  // Read fresh every time the drawer opens: another coach may have changed the workout meanwhile.
  const workout = useQuery({
    queryKey: ['calendar-workout', target.activity.id],
    queryFn: () => readWorkout(target.activity.id),
    staleTime: 0,
    gcTime: 0,
  })

  if (workout.isPending)
    return (
      <div role="status" aria-live="polite" className="space-y-3">
        <span className="sr-only">Loading workout</span>
        <Skeleton className="h-11" />
        <Skeleton className="h-40" />
        <Skeleton className="h-40" />
      </div>
    )
  if (workout.isError)
    return (
      <ErrorState title="We could not load this workout">
        <Button variant="outline" size="sm" className="mt-2" onClick={() => void workout.refetch()}>
          Retry
        </Button>
      </ErrorState>
    )
  return (
    <WorkoutEditor
      key={target.activity.id}
      initial={workout.data}
      flat
      weightUnit={settings.data?.weightUnit ?? 'kg'}
      gymName={me.data?.team?.name ?? 'Your gym'}
      title={`Workout for ${longDate(target.activity.day)}`}
      onSave={async (input: WorkoutInput) => {
        // The failure is already told in a toast; throwing keeps the editor open with the coach's changes.
        if (!(await saveWorkout(target, input))) throw new Error('The workout was not saved.')
      }}
      onCancel={closeWorkout}
    />
  )
}

function NewBody({ target }: { target: Extract<WorkoutTarget, { kind: 'new' }> }) {
  const { saveWorkout, closeWorkout } = useCalendarActions()
  const settings = useSettings()
  const me = useMe()
  return (
    <WorkoutEditor
      key={target.day}
      initial={null}
      flat
      weightUnit={settings.data?.weightUnit ?? 'kg'}
      gymName={me.data?.team?.name ?? 'Your gym'}
      title={`New workout for ${longDate(target.day)}`}
      onSave={async (input: WorkoutInput) => {
        if (!(await saveWorkout(target, input))) throw new Error('The workout was not saved.')
      }}
      onCancel={closeWorkout}
    />
  )
}

export function WorkoutDrawer({
  clientId,
  trainings,
}: {
  clientId: string
  trainings: CalendarTraining[]
}) {
  const { workoutDrawer: target, closeWorkout } = useCalendarActions()
  const client = useClient(clientId)
  const clientName = client.data?.client.name ?? 'The client'
  const activity = target?.kind === 'edit' ? target.activity : null
  const day = target ? (target.kind === 'new' ? target.day : target.activity.day) : null
  const training = activity?.trainingId ? trainings.find((t) => t.id === activity.trainingId) : undefined
  const weekOf = training && day ? Math.floor(dayDiff(mondayOf(day), mondayOf(training.startDate)) / 7) + 1 : null

  return (
    <Sheet open={target !== null} onOpenChange={(open) => !open && closeWorkout()}>
      <SheetContent
        side="right"
        showCloseButton={false}
        className="w-full gap-0 overflow-y-auto p-0 sm:max-w-[38.75rem] data-[side=right]:sm:max-w-[38.75rem]"
      >
        <div className="flex flex-col gap-2.5 border-b border-border px-[1.375rem] py-[1.125rem]">
          <div className="flex items-center gap-1.5">
            <Button variant="outline" size="icon" aria-label="Close" onClick={closeWorkout}>
              <X aria-hidden="true" />
            </Button>
            <span className="flex-1 text-[0.8125rem] font-bold text-muted-foreground">
              {day ? `${longDate(day)} · ${clientName}` : ''}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <SheetTitle className="m-0 min-w-0 flex-1 text-[1.75rem] leading-8 font-extrabold tracking-tight break-words">
              {activity ? (
                <>
                  <span aria-hidden="true">{activity.title ?? 'Workout'}</span>
                  <span className="sr-only">{`Edit ${activity.title ?? 'workout'}`}</span>
                </>
              ) : (
                'New workout'
              )}
            </SheetTitle>
            {activity ? (
              <>
                <StatusPill status={activity.status} minutes={null} />
                {activity.state !== 'published' ? (
                  <span className={dashedPill}>{activity.state === 'draft' ? 'Draft' : 'Unpublished changes'}</span>
                ) : null}
              </>
            ) : (
              <span className={dashedPill}>Draft</span>
            )}
          </div>
          <SheetDescription className="m-0 text-[0.8125rem]">
            {weekOf && training
              ? `Week ${weekOf} of ${training.programName}. The client sees changes only after you publish.`
              : 'The client sees it only after you publish.'}
          </SheetDescription>
        </div>
        <div className="px-[1.375rem] py-4">
          {target?.kind === 'edit' ? <EditBody target={target} /> : null}
          {target?.kind === 'new' ? <NewBody target={target} /> : null}
        </div>
      </SheetContent>
    </Sheet>
  )
}
