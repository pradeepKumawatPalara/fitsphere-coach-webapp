import type { AlertKey, ClientAlert } from '@/lib/api'
import type { Pill } from '@/features/clients/client-types'

// Words for the Needs-attention alerts (D09.2, CW-ADR-039) and the snooze choices of design "01b" B.
// The text always says what is wrong, so colour is never the only signal.

/** Most urgent first, as the API orders them. */
export const ALERT_KEYS: readonly AlertKey[] = [
  'missed_workouts_in_row',
  'training_due',
  'no_food_logged',
  'training_under_50',
  'nutrition_under_50',
  'protein_under_target',
  'no_weigh_in',
  'plan_ends_soon',
]

/** The rule names agreed with the product owner, for the filter list. */
export const ALERT_LABEL: Record<AlertKey, string> = {
  missed_workouts_in_row: 'Missed workouts in a row',
  training_due: 'Training not logged',
  no_food_logged: 'No food logged',
  training_under_50: 'Training under 50%',
  nutrition_under_50: 'Nutrition under 50%',
  protein_under_target: 'Protein under target',
  no_weigh_in: 'No weigh-in',
  plan_ends_soon: 'Plan ends soon',
}

/** Short words for the "Need you today" tile. */
export const ALERT_SHORT: Record<AlertKey, string> = {
  missed_workouts_in_row: 'missing workouts',
  training_due: 'not logged',
  no_food_logged: 'no food',
  training_under_50: 'low training',
  nutrition_under_50: 'low nutrition',
  protein_under_target: 'low protein',
  no_weigh_in: 'no weigh-in',
  plan_ends_soon: 'plan ending',
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** The tag on a client's row, with the number behind it. */
export function alertPill(a: ClientAlert): Pill {
  const v = a.value ?? 0
  switch (a.key) {
    case 'missed_workouts_in_row':
      return { kind: 'bad', label: `Missed ${v} workouts in a row` }
    case 'training_due':
      return { kind: 'warn', label: v === 1 ? 'Workout not logged' : `${v} workouts not logged` }
    case 'no_food_logged':
      return { kind: 'bad', label: `No food logged ${plural(v, 'day')}` }
    case 'training_under_50':
      return { kind: 'warn', label: `Training ${v}% · 7 days` }
    case 'nutrition_under_50':
      return { kind: 'warn', label: `Nutrition ${v}% · 7 days` }
    case 'protein_under_target':
      return { kind: 'review', label: `Protein under target ${plural(v, 'day')}` }
    case 'no_weigh_in':
      return { kind: 'none', label: a.value === null ? 'Never weighed in' : `No weigh-in for ${plural(v, 'day')}` }
    case 'plan_ends_soon':
      return { kind: 'review', label: v === 0 ? 'Plan ends today' : v === 1 ? 'Plan ends tomorrow' : `Plan ends in ${v} days` }
  }
}

// ---- snooze days: worked out on the calendar date in the gym's time zone, never on the browser's clock ----

const MS = 86_400_000
export const MAX_SNOOZE_DAYS = 30

/** "YYYY-MM-DD" of an instant in a time zone. */
export function dayIn(now: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}
export const addDays = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * MS).toISOString().slice(0, 10)
const weekday = (day: string): number => new Date(`${day}T00:00:00Z`).getUTCDay()

/** "Sat 28 Nov". */
export function shortDate(day: string): string {
  return new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(`${day}T00:00:00Z`))
}

export type SnoozeChoice = { label: string; until: string }

/** Tomorrow, in 3 days and next Monday (a week on when today is Monday), as in design "01b" B. */
export function snoozeChoices(today: string): SnoozeChoice[] {
  const toMonday = ((1 - weekday(today) + 7) % 7) || 7
  return [
    { label: 'Tomorrow', until: addDays(today, 1) },
    { label: 'In 3 days', until: addDays(today, 3) },
    { label: 'Next Monday', until: addDays(today, toMonday) },
  ]
}
