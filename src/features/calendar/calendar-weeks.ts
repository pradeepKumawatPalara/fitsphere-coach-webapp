import type { CalendarActivity, CalendarTraining, Plan } from '@/lib/api'
import { planNoteOn, planOn, planWeek } from './plan-days'

// Pure helpers for the client calendar (board "02a · Client calendar | 2"). Days are YYYY-MM-DD text in the
// client's time zone, so no time zone maths happens here. Weeks run Monday to Sunday, as on the board.

export type Day = string

const MS = 86_400_000
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export const WEEKDAYS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'] as const

const utc = (day: Day): number => Date.parse(`${day}T00:00:00Z`)
export const addDays = (day: Day, n: number): Day => new Date(utc(day) + n * MS).toISOString().slice(0, 10)
export const dayDiff = (a: Day, b: Day): number => Math.round((utc(a) - utc(b)) / MS)

/** The Monday of the week that holds this day. */
export function mondayOf(day: Day): Day {
  const sinceMonday = (new Date(utc(day)).getUTCDay() + 6) % 7
  return addDays(day, -sinceMonday)
}

/** The calendar day of an instant in a time zone. */
export function dayIn(instant: Date, timeZone: string): Day {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(instant)
  return parts
}

const dayOfMonth = (day: Day) => Number(day.slice(8, 10))
const monthIndex = (day: Day) => Number(day.slice(5, 7)) - 1
const year = (day: Day) => Number(day.slice(0, 4))

/** "23 – 29 Nov", "30 Nov – 6 Dec", "28 Dec 2026 – 3 Jan 2027" (the year only when it differs from today's). */
export function weekRange(monday: Day, today: Day): string {
  const sunday = addDays(monday, 6)
  const crossesYear = year(monday) !== year(sunday)
  const tail = year(sunday) !== year(today) ? ` ${year(sunday)}` : ''
  if (monthIndex(monday) === monthIndex(sunday))
    return `${dayOfMonth(monday)} – ${dayOfMonth(sunday)} ${MONTHS[monthIndex(sunday)]}${tail}`
  return `${dayOfMonth(monday)} ${MONTHS[monthIndex(monday)]}${crossesYear ? ` ${year(monday)}` : ''} – ${dayOfMonth(sunday)} ${MONTHS[monthIndex(sunday)]}${tail}`
}

/** "Mon 23 Nov": the spoken name of a day cell. */
export function dayName(day: Day): string {
  const w = WEEKDAYS[(new Date(utc(day)).getUTCDay() + 6) % 7] ?? ''
  return `${w} ${dayOfMonth(day)} ${MONTHS[monthIndex(day)]}`
}

export const dayNumber = (day: Day): number => dayOfMonth(day)
/** "NOV" on the first of a month, so a long scroll shows where the months change. */
export const monthMark = (day: Day): string =>
  dayOfMonth(day) === 1 ? (MONTHS[monthIndex(day)] ?? '').toUpperCase() : ''

export type WeekDay = {
  day: Day
  activities: CalendarActivity[]
  isToday: boolean
  isPast: boolean
  /** A plan covers this day: the orange line under the day's header (D08.1). */
  inPlan: boolean
  /** What the plan says for this weekday, for coaches only (D08.1). */
  planNote: string | null
}
export type Week = {
  monday: Day
  range: string
  isCurrent: boolean
  days: WeekDay[]
  /** "Fat loss block · week 3", or null when no day of the week belongs to a program. */
  program: string | null
  /** "Plan · week 3": the week of the plan that covers the first planned day of this week (D08.1). */
  planTag: string | null
  /** The plan behind the tag, so the tag can open it (D08.1). */
  planId: string | null
  workouts: { total: number; done: number; missed: number }
  summary: string
  /** null when there is nothing to measure yet (no workouts, or a week still to come). */
  progress: { percent: number; tone: 'ok' | 'warn' | 'bad' | 'now' } | null
}

/**
 * The status the calendar shows (board "02a · Client calendar | 2"): a workout or meal on a past day that the client
 * never marked reads as Missed. Display only: the API keeps it "due" for compliance and Needs attention (CW-ADR-029).
 */
export function shownStatus(
  activity: Pick<CalendarActivity, 'status' | 'type'>,
  isPast: boolean,
): CalendarActivity['status'] {
  return activity.status === 'planned' && isPast && activity.type !== 'rest' ? 'missed' : activity.status
}

/** Builds the weeks from `firstMonday` for `count` weeks. `today` is the client's own today. */
export function buildWeeks(args: {
  firstMonday: Day
  count: number
  today: Day
  activities: CalendarActivity[]
  trainings: CalendarTraining[]
  /** The client's plans (D08.1); they draw the orange line, the plan tag and the day notes. */
  plans?: Plan[]
}): Week[] {
  const { firstMonday, count, today, activities, trainings, plans = [] } = args
  const byDay = new Map<Day, CalendarActivity[]>()
  for (const a of activities) byDay.set(a.day, [...(byDay.get(a.day) ?? []), a])
  const training = new Map(trainings.map((t) => [t.id, t]))
  const thisMonday = mondayOf(today)

  return Array.from({ length: count }, (_, i) => {
    const monday = addDays(firstMonday, i * 7)
    const days: WeekDay[] = Array.from({ length: 7 }, (_, d) => {
      const day = addDays(monday, d)
      const items = byDay.get(day) ?? []
      const plan = planOn(plans, day)
      return {
        day,
        activities: items,
        isToday: day === today,
        isPast: day < today,
        inPlan: plan !== null,
        planNote: plan ? planNoteOn(plan, day) : null,
      }
    })
    const items = days.flatMap((d) => d.activities)
    const workouts = days.flatMap((d) =>
      d.activities.filter((a) => a.type === 'workout').map((a) => shownStatus(a, d.isPast)),
    )
    const counts = {
      total: workouts.length,
      done: workouts.filter((s) => s === 'done').length,
      missed: workouts.filter((s) => s === 'missed').length,
    }

    const inProgram = items.find((a) => a.trainingId !== null && training.has(a.trainingId))
    const running = inProgram?.trainingId ? training.get(inProgram.trainingId) : undefined
    const weekNo = running ? Math.floor(dayDiff(monday, mondayOf(running.startDate)) / 7) + 1 : null
    const firstPlanned = days.find((d) => d.inPlan)
    const weekPlan = firstPlanned ? planOn(plans, firstPlanned.day) : null
    const isCurrent = monday === thisMonday
    const isPastWeek = monday < thisMonday

    let summary: string
    if (counts.total === 0) summary = 'Nothing planned'
    else if (isPastWeek) summary = `${counts.done} of ${counts.total} done`
    else if (isCurrent)
      summary = `${counts.done} done · ${counts.missed} missed · ${counts.total - counts.done - counts.missed} to go`
    else summary = `${counts.total} workout${counts.total === 1 ? '' : 's'} planned`

    let progress: Week['progress'] = null
    if (counts.total > 0 && (isPastWeek || isCurrent)) {
      const ratio = counts.done / counts.total
      progress = {
        percent: Math.round(ratio * 100),
        tone: isCurrent ? 'now' : ratio >= 1 ? 'ok' : ratio >= 0.5 ? 'warn' : 'bad',
      }
    }

    return {
      monday,
      range: weekRange(monday, today),
      isCurrent,
      days,
      program: running && weekNo ? `${running.programName} · week ${weekNo}` : null,
      planTag: weekPlan && firstPlanned ? `Plan · week ${planWeek(weekPlan, firstPlanned.day)}` : null,
      planId: weekPlan?.id ?? null,
      workouts: counts,
      summary,
      progress,
    }
  })
}

/** "4 × 8 @ 60 kg", "3 × varies", "3 sets": what one exercise asks for, from the set summary. */
export function exerciseDetail(e: {
  setCount: number
  reps: number | null
  weightKg: number | null
}): string {
  if (e.setCount === 0) return 'No sets yet'
  const reps = e.reps === null ? 'varies' : String(e.reps)
  const weight = e.weightKg === null ? '' : ` @ ${e.weightKg} kg`
  return `${e.setCount} × ${reps}${weight}`
}
