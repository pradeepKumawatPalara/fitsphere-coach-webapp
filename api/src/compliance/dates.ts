// Calendar-day helpers for the compliance module (CW-ADR-029, spec D04.1 section 5). A day is the text
// "YYYY-MM-DD". Days are compared as text and moved with whole-day arithmetic on the calendar date alone,
// never on an instant, so a time zone or a daylight saving change cannot shift a day. Only toDay() knows
// about time zones: it turns an instant into the day it falls on there.

export type Day = string

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/
const MS = 86_400_000

function utc(day: Day): number {
  const m = DAY.exec(day)
  if (!m) throw new RangeError(`Not a day (YYYY-MM-DD): ${day}`)
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  // reject 2026-02-30 and the like, which Date.UTC would quietly roll into March
  if (new Date(t).toISOString().slice(0, 10) !== day) throw new RangeError(`Not a real day: ${day}`)
  return t
}

export const addDays = (day: Day, n: number): Day => new Date(utc(day) + n * MS).toISOString().slice(0, 10)

/** Whole days from `b` to `a` (a - b). */
export const dayDiff = (a: Day, b: Day): number => Math.round((utc(a) - utc(b)) / MS)

/** 0 = Sunday ... 6 = Saturday, the same numbering as gym_settings.week_reset_day. */
export const dayOfWeek = (day: Day): number => new Date(utc(day)).getUTCDay()

/** Every day from `start` to `end`, both included. Empty when start is after end. */
export function eachDay(start: Day, end: Day): Day[] {
  const n = dayDiff(end, start)
  return Array.from({ length: Math.max(0, n + 1) }, (_, i) => addDays(start, i))
}

/** The day an instant falls on in a time zone (an IANA name such as "Asia/Kolkata"). */
export function toDay(instant: Date | string, timeZone: string): Day {
  const date = typeof instant === 'string' ? new Date(instant) : instant
  if (Number.isNaN(date.getTime())) throw new RangeError('Not a date')
  // the en-CA format is year-month-day, so no parts need reordering
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date)
}

/**
 * First day of a measuring window of `days` days that ends on `asOf`. It never reaches before the day the
 * client joined, nor (when given) before their first plan item, and a short window is not padded.
 */
export function windowStart(asOf: Day, days: number, joinedOn: Day, firstPlanDay?: Day | null): Day {
  let start = addDays(asOf, -(days - 1))
  if (joinedOn > start) start = joinedOn
  if (firstPlanDay && firstPlanDay > start) start = firstPlanDay
  return start
}

/** First day of the week that contains `asOf`, for a week that starts on `weekResetDay` (0 = Sunday). */
export function weekStart(asOf: Day, weekResetDay: number): Day {
  return addDays(asOf, -((dayOfWeek(asOf) - weekResetDay + 7) % 7))
}

/** Percentage rounded half up, as a whole number. `null` when there is nothing to divide by. */
export function percent(part: number, whole: number): number | null {
  if (whole <= 0) return null
  return Math.floor((200 * part + whole) / (2 * whole))
}
