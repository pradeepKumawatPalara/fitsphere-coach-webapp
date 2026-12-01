import type { Day } from './dates.ts'
import { effectiveStatus, type Activity } from './status.ts'

/**
 * Due workouts: planned workouts on days before `asOf` that the client has not marked done or missed.
 * They never turn into missed by themselves, however old; only the client marks them.
 */
export function dueWorkouts(activities: readonly Activity[], asOf: Day): { count: number; oldestDay: Day | null } {
  let count = 0
  let oldest: Day | null = null
  for (const a of activities) {
    if (a.type !== 'workout' || effectiveStatus(a, asOf) !== 'due') continue
    count += 1
    if (oldest === null || a.day < oldest) oldest = a.day
  }
  return { count, oldestDay: oldest }
}
