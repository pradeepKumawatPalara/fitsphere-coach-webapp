import type { Day } from './dates.ts'
import type { Activity } from './status.ts'

export type NextDue = { type: 'workout' | 'meal'; title: string | null; day: Day }

/**
 * The earliest planned workout or meal on or after `asOf`, ties broken by position (CW-ADR-029, section 5).
 * Rest and lifestyle items are not included. `types` narrows it, e.g. to workouts when nutrition is off.
 */
export function nextDue(activities: readonly Activity[], asOf: Day, types: ReadonlyArray<'workout' | 'meal'> = ['workout', 'meal']): NextDue | null {
  let best: Activity | null = null
  for (const a of activities) {
    if (a.status !== 'planned' || a.day < asOf) continue
    if ((a.type !== 'workout' && a.type !== 'meal') || !types.includes(a.type)) continue
    if (best === null || a.day < best.day || (a.day === best.day && (a.position ?? 0) < (best.position ?? 0))) best = a
  }
  if (best === null || (best.type !== 'workout' && best.type !== 'meal')) return null
  return { type: best.type, title: best.title ?? null, day: best.day }
}
