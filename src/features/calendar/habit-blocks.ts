import type { Habit, HabitEntry, HabitRepeat } from '@/lib/api'
import { addDays, dayDiff, WEEKDAYS, type Day } from './calendar-weeks'

// Pure helpers for the habits on the client calendar (D08.2, CW-D-42). The habits API answers for at most 62 days,
// while the calendar scrolls without end, so habits are read in fixed blocks of four weeks that start on a Monday.
// A block is one query that is fetched once and kept, whichever weeks the screen is showing (query key
// ['habits', clientId, from, to], CLAUDE.md rule 4).

export const BLOCK_DAYS = 28
const REFERENCE_MONDAY: Day = '2024-01-01' // any Monday: the blocks count from it, so every screen cuts them the same way

export type Block = { from: Day; to: Day }

/** The blocks that cover the weeks from `firstMonday` for `weekCount` weeks. */
export function blocksFor(firstMonday: Day, weekCount: number): Block[] {
  const last = addDays(firstMonday, weekCount * 7 - 1)
  const first = Math.floor(dayDiff(firstMonday, REFERENCE_MONDAY) / BLOCK_DAYS)
  const end = Math.floor(dayDiff(last, REFERENCE_MONDAY) / BLOCK_DAYS)
  return Array.from({ length: end - first + 1 }, (_, i) => {
    const from = addDays(REFERENCE_MONDAY, (first + i) * BLOCK_DAYS)
    return { from, to: addDays(from, BLOCK_DAYS - 1) }
  })
}

export type HabitCell = { habit: Habit; entry: HabitEntry }

const REPEAT_WORDS: Record<HabitRepeat, string> = {
  none: 'one day',
  daily: 'daily',
  every_other_day: 'every other day',
  weekly: 'weekly',
  weekdays: 'Mon to Fri',
}

/** "3 L ± 0.5": what the habit asks for. */
export function targetText(h: Pick<Habit, 'targetValue' | 'unit' | 'tolerance'>): string {
  const tol = h.tolerance > 0 ? ` ± ${trim(h.tolerance)}` : ''
  return `${trim(h.targetValue)} ${h.unit}${tol}`
}

/** "3 L ± 0.5 · daily": the second line of a habit card. */
export function habitLine(h: Habit): string {
  return `${targetText(h)} · ${REPEAT_WORDS[h.repeatRule]}`
}

/** "2.2 of 3 L": what the client logged against the target. */
export function loggedText(h: Pick<Habit, 'targetValue' | 'unit'>, value: number): string {
  return `${trim(value)} of ${trim(h.targetValue)} ${h.unit}`
}

/** Whole numbers without decimals, others with up to two ("2.5", "0.25"). */
export function trim(n: number): string {
  return String(Math.round(n * 100) / 100)
}

/** The weekday of a day in words, for "Weekly on Sunday". */
export function weekdayWord(day: Day): string {
  const w = WEEKDAYS[(new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7] ?? 'MON'
  return {
    MON: 'Monday',
    TUE: 'Tuesday',
    WED: 'Wednesday',
    THU: 'Thursday',
    FRI: 'Friday',
    SAT: 'Saturday',
    SUN: 'Sunday',
  }[w]
}

/** "8:00 pm" from "20:00". */
export function clockText(time: string): string {
  const [h = '0', m = '00'] = time.split(':')
  const hour = Number(h)
  return `${hour % 12 === 0 ? 12 : hour % 12}:${m} ${hour < 12 ? 'am' : 'pm'}`
}
