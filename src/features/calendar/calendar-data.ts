import type { useApi } from '@/features/auth/auth-context'
import type { CalendarActivity, CalendarExercise, CalendarItem, ClientCalendar, WorkoutExercise } from '@/lib/api'

// One range of a client's calendar, built from two reads:
//  - the calendar API (GET /v1/coach/clients/:id/calendar, CW-ADR-037) for the workouts and rest days: their
//    content, exercises and whether each is a draft or published;
//  - the overview (GET .../calendar/overview) for what that API does not carry: meals and lifestyle targets,
//    the comment count and "moved from" day of each item, the running program and the client's today.
// The screens only ever see the merged ClientCalendar, so server state stays one query per range.

type Api = ReturnType<typeof useApi>
type Overview = Omit<ClientCalendar, 'activities'> & { activities: Omit<CalendarActivity, 'state'>[] }

/** The same value on every set, else null (the card shows "varies"). */
function same(values: (number | null)[]): number | null {
  const first = values[0]
  return first !== undefined && first !== null && values.every((v) => v === first) ? first : null
}

function summary(activityId: string, e: WorkoutExercise): CalendarExercise {
  const grams = same(e.sets.map((s) => s.weightGrams))
  return {
    id: `${activityId}:${e.position}`,
    label: e.label,
    block: e.block,
    name: e.exercise.name,
    supersetGroup: e.supersetGroup,
    setCount: e.sets.length,
    reps: same(e.sets.map((s) => s.reps)),
    weightKg: grams === null ? null : grams / 1000,
  }
}

export function mergeCalendar(overview: Overview, items: CalendarItem[]): ClientCalendar {
  const extras = new Map(overview.activities.map((a) => [a.id, a]))
  const workouts: CalendarActivity[] = items
    .filter((i) => !i.deleted)
    .map((i) => {
      const extra = extras.get(i.id)
      return {
        id: i.id,
        day: i.day,
        type: i.type,
        position: i.position,
        // a rest day's own title is always "Rest day"; the card shows its note instead
        title: i.content.kind === 'rest' ? null : i.title,
        status: i.status,
        state: i.state,
        movedFromDay: extra?.movedFromDay ?? null,
        coachNote: i.content.coachNote,
        trainingId: extra?.trainingId ?? null,
        commentCount: extra?.commentCount ?? 0,
        exercises: i.content.kind === 'workout' ? i.content.exercises.map((e) => summary(i.id, e)) : [],
      }
    })
  const others: CalendarActivity[] = overview.activities
    .filter((a) => a.type === 'meal' || a.type === 'lifestyle')
    .map((a) => ({ ...a, state: 'published' as const }))
  const activities = [...workouts, ...others].sort((a, b) =>
    a.day === b.day ? a.position - b.position : a.day < b.day ? -1 : 1,
  )
  return { ...overview, activities }
}

export async function fetchCalendarRange(api: Api, clientId: string, from: string, to: string) {
  const base = `/v1/coach/clients/${clientId}/calendar`
  const [overview, workouts] = await Promise.all([
    api.get<Overview>(`${base}/overview?from=${from}&to=${to}`),
    api.get<{ items: CalendarItem[] }>(`${base}?from=${from}&to=${to}`),
  ])
  return mergeCalendar(overview, workouts.items)
}
