import type { Habit, HabitEntry } from '@/lib/api'
import { addDays, mondayOf, type Day } from './calendar-weeks'

// The numbers behind the habit results drawer (board "02g · Habit", D08.2, CW-D-42), worked out from the days the
// habits API already returns for a habit (its scheduled days, with the logged value and a status). Nothing here
// asks the server for more. A day is "scored" once it is over or the client has logged inside or outside the range:
// met, under, over or missed. "Due" (today) and "planned" are not scored yet.

export const SCORED = new Set(['met', 'under', 'over', 'missed'])

export type DayResult = { day: Day; entry: HabitEntry | null }

export type Results = {
  /** Monday to Sunday of the week that holds the chosen day. */
  week: DayResult[]
  weekMet: number
  weekScored: number
  /** Scheduled days in a row that were met, counting back from the latest scored day. */
  run: number
  /** The scheduled days of the last 30 days that end on `last30End`, oldest first. */
  last30: HabitEntry[]
  last30Met: number
  last30Scored: number
  last30End: Day
  /** What was logged, newest first. */
  logged: HabitEntry[]
}

/** The range to ask the API for so that the week and the 30 days are both covered (at most 62 days). */
export function resultsRange(day: Day, today: Day): { from: Day; to: Day } {
  const end = day < today ? day : today
  const monday = mondayOf(day)
  const from = addDays(end, -29)
  const sunday = addDays(monday, 6)
  return { from: monday < from ? monday : from, to: sunday > end ? sunday : end }
}

export function resultsOf(entries: HabitEntry[], habit: Pick<Habit, 'id'>, day: Day, today: Day): Results {
  const mine = entries
    .filter((e) => e.habitId === habit.id)
    .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0))
  const byDay = new Map(mine.map((e) => [e.day, e]))
  const monday = mondayOf(day)
  const week = Array.from({ length: 7 }, (_, i) => {
    const d = addDays(monday, i)
    return { day: d, entry: byDay.get(d) ?? null }
  })
  const weekScored = week.filter((w) => w.entry && SCORED.has(w.entry.status))
  const last30End = day < today ? day : today
  const from = addDays(last30End, -29)
  const last30 = mine.filter((e) => e.day >= from && e.day <= last30End)
  const scored = last30.filter((e) => SCORED.has(e.status))

  let run = 0
  const upTo = mine.filter((e) => e.day <= last30End && SCORED.has(e.status))
  for (let i = upTo.length - 1; i >= 0 && upTo[i]?.status === 'met'; i--) run++

  return {
    week,
    weekMet: weekScored.filter((w) => w.entry?.status === 'met').length,
    weekScored: weekScored.length,
    run,
    last30,
    last30Met: scored.filter((e) => e.status === 'met').length,
    last30Scored: scored.length,
    last30End,
    logged: mine.filter((e) => e.value !== null).sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0)),
  }
}

/** Bar heights in percent of the chart, and where the "met" band sits, for a habit and the values it was logged with. */
export function chartScale(habit: Pick<Habit, 'metMin' | 'metMax'>, entries: HabitEntry[]) {
  const top = Math.max(habit.metMax, ...entries.map((e) => e.value ?? 0)) * 1.15 || 1
  const pct = (v: number) => Math.max(0, Math.min(100, (v / top) * 100))
  return {
    pct,
    bandBottom: pct(habit.metMin),
    bandHeight: Math.max(2, pct(habit.metMax) - pct(habit.metMin)),
  }
}
