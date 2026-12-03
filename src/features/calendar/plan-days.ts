import type { Plan, PlanWeekday } from '@/lib/api'

// Which plan covers a day and what it says for that day (task D08.1, CW-D-47). Kept apart from plan-helpers.ts so the
// week builder (calendar-weeks.ts) can use it without a cycle. Days are YYYY-MM-DD text in the client's time zone.

export const PLAN_WEEKDAYS: PlanWeekday[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']

const MS = 86_400_000
const utc = (day: string) => Date.parse(`${day}T00:00:00Z`)

/** The plan that covers a day, if any (plans never overlap, so there is at most one). */
export function planOn(plans: Plan[], day: string): Plan | null {
  return plans.find((p) => p.startDate <= day && day <= p.endDate) ?? null
}

/** The weekday key of a day: "2026-11-23" is "mon". */
export function weekdayKey(day: string): PlanWeekday {
  return PLAN_WEEKDAYS[(new Date(utc(day)).getUTCDay() + 6) % 7] as PlanWeekday
}

/** What the plan says for this day's weekday, or null. */
export function planNoteOn(plan: Plan, day: string): string | null {
  const note = plan.dailyNotes[weekdayKey(day)]
  return note && note.trim() !== '' ? note.trim() : null
}

/** "Plan · week 3": the week of the plan that this day is in, counted from the plan's start day. */
export function planWeek(plan: Plan, day: string): number {
  return Math.floor(Math.round((utc(day) - utc(plan.startDate)) / MS) / 7) + 1
}
