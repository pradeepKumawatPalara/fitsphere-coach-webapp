import { percent, windowStart, type Day } from './dates.ts'
import { effectiveStatus, type Activity } from './status.ts'

/**
 * Training % for the `days` days ending on `asOf`: done / (done + missed + due), a whole number, or null
 * when no workout is counted ("No plan" is not 0 %). Today's workout counts only once it is done.
 *
 * `activities` should hold the client's workouts from their first one on, so the first plan item is known;
 * pass `firstPlanDay` when only a part of them is loaded.
 */
export function trainingPercent(activities: readonly Activity[], asOf: Day, days: number, joinedOn: Day, firstPlanDay?: Day | null): number | null {
  const counts = trainingCounts(activities, asOf, days, joinedOn, firstPlanDay)
  return counts ? percent(counts.done, counts.counted) : null
}

/**
 * The two numbers behind trainingPercent: workouts done and workouts counted (done + missed + due) in the
 * window. Null when the client has no workout at all. The Needs-attention alerts (CW-ADR-038) use `counted`
 * to leave out a window with too few workouts to judge.
 */
export function trainingCounts(
  activities: readonly Activity[],
  asOf: Day,
  days: number,
  joinedOn: Day,
  firstPlanDay?: Day | null,
): { done: number; counted: number } | null {
  const workouts = activities.filter((a) => a.type === 'workout')
  const first = firstPlanDay ?? workouts.reduce<Day | null>((min, a) => (min === null || a.day < min ? a.day : min), null)
  if (first === null) return null
  const start = windowStart(asOf, days, joinedOn, first)

  let done = 0
  let counted = 0
  for (const a of workouts) {
    if (a.day < start || a.day > asOf) continue
    const status = effectiveStatus(a, asOf)
    if (a.day === asOf && status !== 'done') continue // today is never counted against the client
    if (status === 'planned') continue
    counted += 1
    if (status === 'done') done += 1
  }
  return { done, counted }
}
