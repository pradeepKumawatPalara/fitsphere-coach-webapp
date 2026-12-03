import { csvCell } from '@/features/clients/export-csv'
import type { CalendarActivity } from '@/lib/api'
import { dayDiff, dayName, exerciseDetail, shownStatus, type Day } from './calendar-weeks'
import { habitLine, loggedText, type HabitCell } from './habit-blocks'
import { STATUS } from './habit-look'

// The calendar CSV (toolbar Export of board "02a · Client calendar | 2"): one row per entry of the chosen days, with
// the same fixed columns every time. The status words are the ones on the cards, so a past entry the client never
// marked reads as Missed here too. Built in the browser from what the API returned (CLAUDE.md rule 6).

export const CALENDAR_COLUMNS = ['Date', 'Day', 'Type', 'Title', 'Status', 'Details', 'Comments', 'Coach note'] as const

export const MAX_EXPORT_DAYS = 366

/** The checks on the two days; null when the range is fine. */
export function rangeProblem(from: Day, to: Day): string | null {
  if (!from || !to) return 'Choose both days.'
  if (to < from) return 'The last day cannot be before the first day.'
  if (dayDiff(to, from) + 1 > MAX_EXPORT_DAYS) return `Choose at most ${MAX_EXPORT_DAYS} days.`
  return null
}

const TYPE_WORD: Record<CalendarActivity['type'], string> = {
  workout: 'Workout',
  meal: 'Meal',
  lifestyle: 'Target',
  rest: 'Rest day',
}

const STATUS_WORD = { done: 'Done', missed: 'Missed', planned: 'Planned' } as const

function activityRow(a: CalendarActivity, today: Day): string[] {
  const isPast = a.day < today
  const shown = shownStatus(a, isPast)
  const status =
    a.type === 'rest' ? '' : shown === 'planned' && a.day === today ? 'Due today' : STATUS_WORD[shown]
  const details = a.exercises
    .map((e) => `${e.label ? `${e.label} ` : ''}${e.name} ${exerciseDetail(e)}`)
    .join('; ')
  return [
    a.day,
    dayName(a.day).split(' ')[0] ?? '',
    TYPE_WORD[a.type],
    a.title ?? '',
    status,
    details,
    a.commentCount > 0 ? String(a.commentCount) : '',
    a.coachNote ?? '',
  ]
}

function habitRow({ habit, entry }: HabitCell): string[] {
  return [
    entry.day,
    dayName(entry.day).split(' ')[0] ?? '',
    'Habit',
    habit.name,
    STATUS[entry.status].label,
    entry.value !== null ? loggedText(habit, entry.value) : habitLine(habit),
    '',
    habit.note ?? '',
  ]
}

/** The CSV text for the days from `from` to `to` (both included), in date order. */
export function calendarCsv(args: {
  activities: CalendarActivity[]
  habits: HabitCell[]
  from: Day
  to: Day
  today: Day
}): string {
  const { activities, habits, from, to, today } = args
  const inRange = (day: Day) => day >= from && day <= to
  const rows = [
    ...activities.filter((a) => inRange(a.day)).map((a) => ({ day: a.day, order: a.position, cells: activityRow(a, today) })),
    // habits after the day's own entries
    ...habits.filter((h) => inRange(h.entry.day)).map((h) => ({ day: h.entry.day, order: 1e6, cells: habitRow(h) })),
  ].sort((a, b) => (a.day === b.day ? a.order - b.order : a.day < b.day ? -1 : 1))
  const bom = String.fromCharCode(0xfeff) // makes Excel read the file as UTF-8
  const lines = [CALENDAR_COLUMNS.map(csvCell).join(','), ...rows.map((r) => r.cells.map(csvCell).join(','))]
  return `${bom}${lines.join('\r\n')}\r\n`
}
