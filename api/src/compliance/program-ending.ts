import { lastDate } from '../routes/program-assign.ts'
import { dayDiff, type Day } from './dates.ts'

// The "Program ending soon" automatic task of the Dashboard's to-do (task D09.3, spec
// docs/specs/D09.3-dashboard-tasks-feed-touchpoints.md 5.2, decision CW-ADR-044). Pure: no database, no clock.
// The end day is the Programs tab's own calculation (`lastDate()` in routes/program-assign.ts), never a copy of it.

/** How many days before a program's last day the task appears (Mudit, 2 Dec 2026). */
export const PROGRAM_ENDING_DAYS = 7

export type ProgramEndingFacts = {
  /** Only Standard programs end on a known day; Live programs never get the task. */
  type: 'standard' | 'live'
  /** The program's number of weeks (rows in coach.program_weeks). */
  weeks: number
  startDate: Day
  startFromDay: number
  /** The start days of the client's other active trainings (a next program, when one starts after the end). */
  otherStarts: readonly Day[]
  /** Today in the client's time zone. */
  today: Day
}

/**
 * When the task shows: the program's last day is today or within the next 7 days, and no other active training of
 * the client starts after that day. Returns the last day and the days left (0 = ends today), or null.
 */
export function programEnding(f: ProgramEndingFacts): { end: Day; left: number } | null {
  if (f.type !== 'standard' || f.weeks < 1) return null
  const end = lastDate('standard', f.weeks, [], { start_date: f.startDate, start_from_day: f.startFromDay })
  if (end === null) return null
  const left = dayDiff(end, f.today)
  if (left < 0 || left > PROGRAM_ENDING_DAYS) return null
  if (f.otherStarts.some((start) => start > end)) return null
  return { end, left }
}

/** "Meera's program "Fat loss foundations" ends in 3 days: assign the next one". */
export function programEndingText(clientName: string | null, programName: string, left: number): string {
  const first = (clientName ?? '').trim().split(/\s+/)[0] || 'This client'
  const when = left === 0 ? 'today' : left === 1 ? 'tomorrow' : `in ${left} days`
  return `${first}'s program "${programName}" ends ${when}: assign the next one`
}
