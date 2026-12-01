import { dayDiff, percent, type Day } from './dates.ts'
import type { Summary, SummaryInput } from './summary.ts'

// What needs a coach's attention on the Clients list ("NEEDS" filters, the status pill and the "most urgent"
// order) and the three summary tiles. These definitions are NOT in CW-ADR-029: they are the proposal made
// while building the Clients list (spec D04.1, section 4c), to be confirmed. The Needs-attention alert
// rules of D09.2 may refine them.
//
// They are defined on a few plain facts about a client (NeedFacts), so the list can work them out for a
// whole gym from a light query, and the full summary of one client gives exactly the same answer.

export type NeedKey = 'overdue' | 'due_soon' | 'no_plan' | 'no_touchpoint'
export const NEED_KEYS: readonly NeedKey[] = ['overdue', 'due_soon', 'no_plan', 'no_touchpoint']

/** How many days ahead a planned workout counts as "due soon" (today included). */
export const DUE_SOON_DAYS = 2

export type NeedFacts = {
  asOf: Day
  trainingOn: boolean
  touchpointsOn: boolean
  /** Past workouts the client has not marked, and the oldest of them. */
  dueCount: number
  oldestDue: Day | null
  /** The first workout planned from today on (a meal is not a workout), or null. */
  nextWorkout: Day | null
  /** Coach actions counted this week. */
  touchpointsThisWeek: number
}

/**
 * The needs of one client:
 *  - overdue:       at least one past workout is due (the client has not marked it);
 *  - due_soon:      the next planned workout is today or within 2 days;
 *  - no_plan:       training is on and no workout is planned from today on;
 *  - no_touchpoint: touchpoints are on and no coach action counted this week.
 * A module that is switched off for the client never produces its need.
 */
export function needsFrom(f: NeedFacts): NeedKey[] {
  const out: NeedKey[] = []
  if (f.trainingOn && f.dueCount > 0) out.push('overdue')
  if (f.trainingOn && f.nextWorkout !== null && dayDiff(f.nextWorkout, f.asOf) <= DUE_SOON_DAYS) out.push('due_soon')
  if (f.trainingOn && f.nextWorkout === null) out.push('no_plan')
  if (f.touchpointsOn && f.touchpointsThisWeek === 0) out.push('no_touchpoint')
  return out
}

/** The same facts, read from a client's full summary and plan. */
export function factsOf(input: SummaryInput, summary: Summary): NeedFacts {
  // with training switched off a client has no workouts to speak of: no plan, nothing due
  let nextWorkout: Day | null = null
  for (const a of summary.training === null ? [] : input.activities) {
    if (a.type === 'workout' && a.status === 'planned' && a.day >= summary.asOf && (nextWorkout === null || a.day < nextWorkout)) nextWorkout = a.day
  }
  return {
    asOf: summary.asOf,
    trainingOn: summary.training !== null,
    touchpointsOn: summary.touchpoints !== null,
    dueCount: summary.due?.count ?? 0,
    oldestDue: summary.due?.oldestDay ?? null,
    nextWorkout,
    touchpointsThisWeek: summary.touchpoints?.thisWeek ?? 0,
  }
}

export const needsOf = (input: SummaryInput, summary: Summary): NeedKey[] => needsFrom(factsOf(input, summary))

/** Where a client stands in the "most urgent" order. A smaller rank is more urgent; `day` breaks a tie inside a rank. */
export type Urgency = { rank: number; day: string }

/**
 * The "most urgent" order of the Clients list: overdue first (the oldest unmarked workout first), then due
 * soon (the soonest first), then no plan, then no touchpoint this week, then everyone else. Clients that tie
 * keep the order they came in (by name).
 */
export function urgencyFrom(f: Pick<NeedFacts, 'oldestDue' | 'nextWorkout'>, needs: readonly NeedKey[]): Urgency {
  const first = NEED_KEYS.findIndex((k) => needs.includes(k))
  if (first === 0) return { rank: 0, day: f.oldestDue ?? '' }
  if (first === 1) return { rank: 1, day: f.nextWorkout ?? '' }
  return { rank: first === -1 ? NEED_KEYS.length : first, day: '' }
}

export const compareUrgency = (a: Urgency, b: Urgency): number => a.rank - b.rank || (a.day < b.day ? -1 : a.day > b.day ? 1 : 0)

/** What the tiles need from each client: the 30-day figures, the touchpoint goal and the needs. */
export type TileFacts = {
  training30: number | null
  nutrition30: number | null
  /** null when touchpoints are off for the client. */
  touchpoints: { goal: number; met: boolean | null } | null
  needs: readonly NeedKey[]
}

export type Overview = {
  /** Average of the clients' 30-day figures, whole numbers, null when no client has one. */
  compliance: { both: number | null; training: number | null; nutrition: number | null }
  /** Clients that met their weekly touchpoint goal, of those with touchpoints on and a goal. */
  touchpoints: { met: number; of: number }
  needs: Record<NeedKey, number>
}

/** The numbers of the Clients tiles and of the NEEDS filter, over a set of clients. */
export function overviewOf(clients: readonly TileFacts[]): Overview {
  const training: number[] = []
  const nutrition: number[] = []
  let met = 0
  let of = 0
  const needs: Record<NeedKey, number> = { overdue: 0, due_soon: 0, no_plan: 0, no_touchpoint: 0 }
  for (const c of clients) {
    if (c.training30 !== null) training.push(c.training30)
    if (c.nutrition30 !== null) nutrition.push(c.nutrition30)
    if (c.touchpoints && c.touchpoints.goal > 0) {
      of += 1
      if (c.touchpoints.met) met += 1
    }
    for (const k of c.needs) needs[k] += 1
  }
  const mean = (values: number[]) => (values.length === 0 ? null : percent(values.reduce((a, b) => a + b, 0), values.length * 100))
  return { compliance: { both: mean([...training, ...nutrition]), training: mean(training), nutrition: mean(nutrition) }, touchpoints: { met, of }, needs }
}

/** The tile facts of a client from their full summary. */
export const tileFactsOf = (input: SummaryInput, summary: Summary): TileFacts => ({
  training30: summary.training?.d30 ?? null,
  nutrition30: summary.nutrition?.d30 ?? null,
  touchpoints: summary.touchpoints ? { goal: summary.touchpoints.goal, met: summary.touchpoints.met } : null,
  needs: needsOf(input, summary),
})
