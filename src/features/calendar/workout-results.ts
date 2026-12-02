import { durationText, weightIn } from '@/features/workouts/prescription'
import type { WorkoutExercise, WorkoutResults } from '@/lib/api'

// How the results drawer (board 02c, task D07.1) lines the client's log up with the coach's plan.

export type LoggedExercise = NonNullable<WorkoutResults['logged']>['exercises'][number]

const normal = (name: string) => name.trim().toLowerCase()

/** Pairs each planned exercise with the logged one of the same name (each logged one only once). */
export function pairExercises(plan: WorkoutExercise[], logged: LoggedExercise[]) {
  const used = new Set<number>()
  const pairs = plan.map((p) => {
    const at = logged.findIndex((l, i) => !used.has(i) && normal(l.name) === normal(p.exercise.name))
    if (at >= 0) used.add(at)
    return { plan: p, logged: at >= 0 ? (logged[at] as LoggedExercise) : null }
  })
  return { pairs, extra: logged.filter((_, i) => !used.has(i)) }
}

/** "60 × 8", "45 s", "8", or a dash when the client did not log this set. */
export function loggedSetText(set: LoggedExercise['sets'][number] | undefined, unit: 'kg' | 'lb'): string {
  if (!set) return '—'
  const weight = set.weightGrams === null ? null : weightIn(set.weightGrams, unit)
  if (set.reps !== null) return weight === null ? String(set.reps) : `${weight} × ${set.reps}`
  if (set.seconds !== null)
    return weight === null ? durationText(set.seconds) : `${weight} × ${durationText(set.seconds)}`
  return '—'
}
