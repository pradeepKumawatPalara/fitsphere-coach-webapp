import { addDays, eachDay, weekStart, type Day } from './dates.ts'
import { effectiveStatus, type Activity } from './status.ts'

// The expanded Needs-attention row of the Dashboard (design "01 · Dashboard · Needs attention as a list... | 2";
// Dashboard owner, 3 Dec 2026; spec D09.3 section 5.7): a grid of the last 4 weeks and "This week: X of Y
// workouts done". The weeks are the gym's weeks (week_reset_day), the current one last, so the grid has 28 days.

export const RECENT_WEEKS = 4

/**
 * done     at least one workout that day and every one of them done
 * missed   a workout that day was marked missed, or its day has ended without a mark (due)
 * rest     no workout planned that day (a rest day, or nothing on the calendar)
 * coming   a day after today
 * Today is `today: true` as well: not done yet, it is shown outlined and counts neither way (as in the streak).
 */
export type DayMark = 'done' | 'missed' | 'rest' | 'coming'
export type RecentDay = { day: Day; mark: DayMark; today: boolean }
export type RecentWeeks = { days: RecentDay[]; thisWeek: { done: number; planned: number } }

/** The first day of the grid: the start of the week RECENT_WEEKS - 1 weeks before the current one. */
export function recentWeeksStart(asOf: Day, weekResetDay: number): Day {
  return addDays(weekStart(asOf, weekResetDay), -7 * (RECENT_WEEKS - 1))
}

export function recentWeeks(activities: readonly Activity[], asOf: Day, weekResetDay: number): RecentWeeks {
  const start = recentWeeksStart(asOf, weekResetDay)
  const week = weekStart(asOf, weekResetDay)
  const end = addDays(start, 7 * RECENT_WEEKS - 1)
  const byDay = new Map<Day, Activity[]>()
  for (const a of activities) if (a.type === 'workout') byDay.set(a.day, [...(byDay.get(a.day) ?? []), a])

  const days = eachDay(start, end).map((day): RecentDay => {
    const today = day === asOf
    if (day > asOf) return { day, mark: 'coming', today }
    const marks = (byDay.get(day) ?? []).map((a) => effectiveStatus(a, asOf))
    if (marks.length === 0) return { day, mark: 'rest', today }
    if (marks.some((m) => m === 'missed' || m === 'due')) return { day, mark: 'missed', today }
    if (marks.every((m) => m === 'done')) return { day, mark: 'done', today }
    return { day, mark: 'coming', today } // today, a workout not done yet
  })

  let done = 0
  let planned = 0
  for (const day of eachDay(week, addDays(week, 6))) {
    for (const a of byDay.get(day) ?? []) {
      planned += 1
      if (a.status === 'done') done += 1
    }
  }
  return { days, thisWeek: { done, planned } }
}
