import type { Queryable } from '../db.ts'

// What the client did with a coach workout on the phone, read from coach_read.coach_workout_progress (migration 0029;
// the client repo's D-177). One row per workout, keyed by the workout's id and day; `logs` is keyed by our
// workout_exercises.id. Nothing here writes. The client's data is untrusted JSON, so it is read defensively.
//
// "Done" is the client app's own rule (its D-176), so the calendar and the phone agree: the timer has finished or every
// exercise is marked; at least one exercise is Complete; no timer is running or paused. A workout with everything
// Skipped is not done, and a rest day is never done.

export type Mark = 'complete' | 'skipped'

export type ProgressRow = {
  logs: unknown
  saved_at: Date | null
  timer_started_at: Date | null
  timer_done_at: Date | null
  timer_counted_seconds: number | null
}

export type ExerciseProgress = {
  id: string
  /** The letter on the plan (A1, B…), so the screen can line a mark up with the exercise it belongs to. */
  label: string | null
  name: string
  mark: Mark | null
  comment: string | null
  /** The photos the client attached (ids only, never a link: the screen asks for one when it shows it). */
  photoIds: string[]
}
export type WorkoutProgress = {
  done: boolean
  savedAt: string | null
  /** The seconds the timer counted (pauses left out), when the client used it. */
  timerSeconds: number | null
  exercises: ExerciseProgress[]
}

const record = (v: unknown): Record<string, unknown> | null =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const MAX_PHOTOS_PER_EXERCISE = 6

/**
 * The photo ids in an exercise's log. The client's table keeps them as `files: [{ id, kind: 'photo' }]` (videos stay on
 * the phone); their plan also names a `photos` list of ids, so both are read. Only UUIDs, each once, at most six.
 */
export function photoIdsOf(log: Record<string, unknown> | null): string[] {
  const found: string[] = []
  const add = (v: unknown) => {
    if (typeof v === 'string' && UUID.test(v) && !found.includes(v.toLowerCase())) found.push(v.toLowerCase())
  }
  if (Array.isArray(log?.files)) {
    for (const f of log.files) {
      const file = record(f)
      if (file && (file.kind === undefined || file.kind === 'photo')) add(file.id)
    }
  }
  if (Array.isArray(log?.photos)) for (const p of log.photos) add(p)
  return found.slice(0, MAX_PHOTOS_PER_EXERCISE)
}

/** The progress for a workout's current exercises, or null when the phone never saved anything for it. */
export function progressOf(
  row: ProgressRow | undefined,
  exercises: Array<{ id: string; name: string; label?: string | null }>,
): WorkoutProgress | null {
  if (!row) return null
  const logs = record(row.logs) ?? {}
  const list: ExerciseProgress[] = exercises.map((e) => {
    const log = record(logs[e.id])
    const mark = log?.mark === 'complete' || log?.mark === 'skipped' ? log.mark : null
    const comment = typeof log?.comment === 'string' && log.comment.trim() !== '' ? log.comment.trim().slice(0, 500) : null
    return { id: e.id, label: e.label ?? null, name: e.name, mark, comment, photoIds: photoIdsOf(log) }
  })
  const marked = list.filter((e) => e.mark !== null).length
  const complete = list.filter((e) => e.mark === 'complete').length
  const timerStarted = row.timer_started_at !== null
  const timerDone = row.timer_done_at !== null
  const done =
    (!timerStarted || timerDone) && (timerDone || (list.length > 0 && marked === list.length)) && complete > 0
  return {
    done,
    savedAt: row.saved_at ? new Date(row.saved_at).toISOString() : null,
    timerSeconds:
      typeof row.timer_counted_seconds === 'number' && row.timer_counted_seconds >= 0
        ? Math.round(row.timer_counted_seconds)
        : null,
    exercises: list,
  }
}

/** Loads one calendar workout's progress (gym-scoped by the view). Null when none was saved or it is not a workout. */
export async function loadProgress(
  q: Queryable,
  activity: { id: string; day: string; type: string },
): Promise<WorkoutProgress | null> {
  if (activity.type !== 'workout') return null
  const row = (
    await q.query<ProgressRow>(
      `select logs, saved_at, timer_started_at, timer_done_at, timer_counted_seconds
         from coach_read.coach_workout_progress where workout_id = $1 and day = $2::date`,
      [activity.id, activity.day],
    )
  ).rows[0]
  if (!row) return null
  const exercises = (
    await q.query<{ id: string; exercise_name: string; label: string | null }>(
      'select id::text as id, exercise_name, label from coach.workout_exercises where activity_id = $1 order by position',
      [activity.id],
    )
  ).rows.map((e) => ({ id: e.id, name: e.exercise_name, label: e.label }))
  return progressOf(row, exercises)
}
