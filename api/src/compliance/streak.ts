import { eachDay, type Day } from './dates.ts'
import { effectiveStatus, type Activity } from './status.ts'

/**
 * Streak (CW-ADR-029, section 3). Walk the days from the day the client joined to `asOf`:
 *  - a missed or due workout resets the run to 0;
 *  - a done workout day, a rest day, and a day with nothing planned each add 1;
 *  - today's workout, if not done yet, neither adds nor resets.
 * It is recalculated from the current marks, so marking a due workout done later restores the run.
 * `current` is the run at the end, `best` the longest run since joining.
 */
export function streak(activities: readonly Activity[], asOf: Day, joinedOn: Day): { current: number; best: number } {
  const byDay = new Map<Day, Activity[]>()
  for (const a of activities) {
    if (a.type !== 'workout' && a.type !== 'rest') continue
    byDay.set(a.day, [...(byDay.get(a.day) ?? []), a])
  }

  let run = 0
  let best = 0
  for (const day of eachDay(joinedOn, asOf)) {
    const items = byDay.get(day) ?? []
    const workouts = items.filter((a) => a.type === 'workout').map((a) => effectiveStatus(a, asOf))
    if (workouts.some((s) => s === 'missed' || s === 'due')) run = 0
    else if (workouts.some((s) => s === 'planned')) continue // today, not done yet: holds the run
    else run += 1 // all done, or a rest day, or nothing planned
    if (run > best) best = run
  }
  return { current: run, best }
}
