import type { Day } from './dates.ts'
import { dueWorkouts } from './due.ts'
import { nextDue, type NextDue } from './next-due.ts'
import { nutritionPercent, type NutritionDay, type Target } from './nutrition.ts'
import type { Activity } from './status.ts'
import { streak } from './streak.ts'
import { touchpoints, type TouchEvent } from './touchpoints.ts'
import { trainingPercent } from './training.ts'

export type SummaryInput = {
  asOf: Day
  joinedOn: Day
  /** The client's time zone, else the gym's, else Asia/Kolkata. */
  timeZone: string
  flags: { training: boolean; nutrition: boolean; touchpoints: boolean }
  activities: readonly Activity[]
  nutritionDays: readonly NutritionDay[]
  targets: readonly Target[]
  touchEvents: readonly TouchEvent[]
  weekResetDay: number
  weeklyGoal: number
}

export type Summary = {
  training: { d7: number | null; d30: number | null; d90: number | null } | null
  nutrition: { d7: number | null; d30: number | null; d90: number | null } | null
  streak: { current: number; best: number } | null
  touchpoints: { thisWeek: number; goal: number; met: boolean | null } | null
  nextDue: NextDue | null
  due: { count: number; oldestDay: Day | null } | null
  asOf: Day
}

/**
 * The five numbers for one client. A module that is switched off for the client gives null, not 0
 * (AC-CMP-14): training off also removes the streak and the due count, which come from workouts, and
 * next due then looks at meals only (and at workouts only when nutrition is off).
 */
export function buildSummary(input: SummaryInput): Summary {
  const { asOf, joinedOn, flags } = input
  const windows = (f: (days: number) => number | null) => ({ d7: f(7), d30: f(30), d90: f(90) })
  const types: Array<'workout' | 'meal'> = [...(flags.training ? (['workout'] as const) : []), ...(flags.nutrition ? (['meal'] as const) : [])]
  return {
    training: flags.training ? windows((d) => trainingPercent(input.activities, asOf, d, joinedOn)) : null,
    nutrition: flags.nutrition ? windows((d) => nutritionPercent(input.nutritionDays, input.targets, asOf, d, joinedOn)) : null,
    streak: flags.training ? streak(input.activities, asOf, joinedOn) : null,
    touchpoints: flags.touchpoints ? touchpoints(input.touchEvents, asOf, input.weekResetDay, input.weeklyGoal, input.timeZone) : null,
    nextDue: nextDue(input.activities, asOf, types),
    due: flags.training ? dueWorkouts(input.activities, asOf) : null,
    asOf,
  }
}
