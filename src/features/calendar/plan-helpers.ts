import type { Plan, PlanStatus, PlanUnit, PlanWeekday } from '@/lib/api'
import { addDays, dayDiff, type Day } from './calendar-weeks'
import { PLAN_WEEKDAYS } from './plan-days'

export { planNoteOn, planOn, planWeek, weekdayKey } from './plan-days'
export { PLAN_WEEKDAYS }

// Pure helpers for plans on the client calendar (task D08.1, CW-D-47, boards "02e · Plans" and "02f · Add plan"):
// which plan covers a day, the note it gives that weekday, and the words of the list and the form. Days are
// YYYY-MM-DD text in the client's time zone.

export const WEEKDAY_NAMES: Record<PlanWeekday, string> = {
  mon: 'Monday',
  tue: 'Tuesday',
  wed: 'Wednesday',
  thu: 'Thursday',
  fri: 'Friday',
  sat: 'Saturday',
  sun: 'Sunday',
}
export const MAX_PLAN_DAYS = 365
export const MAX_PLAN_WEEKS = 52

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const parts = (day: Day) => day.split('-').map(Number) as [number, number, number]

/** "23 Nov": a short date. */
export function shortDate(day: Day): string {
  const [, m, d] = parts(day)
  return `${d} ${MONTHS[m - 1]}`
}

/** "Mon, 23 Nov 2026". */
export function longDate(day: Day): string {
  const [y, m, d] = parts(day)
  return `${SHORT_DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}, ${d} ${MONTHS[m - 1]} ${y}`
}

/** "23 Nov – 20 Dec 2026" (the first year too when the plan crosses a year). */
export function planRange(plan: Pick<Plan, 'startDate' | 'endDate'>): string {
  const [y1] = parts(plan.startDate)
  const [y2] = parts(plan.endDate)
  const from = y1 === y2 ? shortDate(plan.startDate) : `${shortDate(plan.startDate)} ${y1}`
  return `${from} – ${shortDate(plan.endDate)} ${y2}`
}

export const STATUS_LABEL: Record<PlanStatus, string> = {
  current: 'Current',
  upcoming: 'Upcoming',
  completed: 'Completed',
}

/** "day 5 of 28", "starts 7 Dec", "ended 18 Oct". */
export function planProgress(plan: Plan, today: Day): string {
  if (plan.status === 'current') return `day ${dayDiff(today, plan.startDate) + 1} of ${plan.days}`
  if (plan.status === 'upcoming') return `starts ${shortDate(plan.startDate)}`
  return `ended ${shortDate(plan.endDate)}`
}

export const daysText = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`

/** How many weekdays have a note ("3 of 7 days filled"). */
export function notesFilled(plan: Pick<Plan, 'dailyNotes'>): number {
  return PLAN_WEEKDAYS.filter((d) => (plan.dailyNotes[d] ?? '').trim() !== '').length
}

/** "Single-arm push, slow tempo": the text of the priorities box, and back. */
export const prioritiesText = (list: string[]) => list.join(', ')
export function parsePriorities(text: string): string[] {
  return text
    .split(',')
    .map((p) => p.trim())
    .filter((p) => p !== '')
}

export const lengthInDays = (value: number, unit: PlanUnit) => (unit === 'weeks' ? value * 7 : value)

/** The last day of a plan that starts on `start` and runs `value` days or weeks. */
export const endOf = (start: Day, value: number, unit: PlanUnit): Day =>
  addDays(start, lengthInDays(value, unit) - 1)

/**
 * The length that an end day gives: whole weeks when the unit is weeks and the days divide by 7, else days.
 * `switched` is true when the coach counted in weeks and the end day is not a whole number of weeks.
 */
export function lengthFor(
  start: Day,
  end: Day,
  unit: PlanUnit,
): { value: number; unit: PlanUnit; switched: boolean } | null {
  const days = dayDiff(end, start) + 1
  if (days < 1 || days > MAX_PLAN_DAYS) return null
  if (unit === 'weeks' && days % 7 === 0) return { value: days / 7, unit: 'weeks', switched: false }
  return { value: days, unit: 'days', switched: unit === 'weeks' }
}
