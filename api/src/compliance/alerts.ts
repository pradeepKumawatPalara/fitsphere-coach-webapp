import { addDays, dayDiff, percent, type Day } from './dates.ts'
import { nutritionCounts, PROTEIN_MIN_PERCENT, targetFor, type NutritionDay, type Target } from './nutrition.ts'
import type { PeriodRange } from './period.ts'
import { effectiveStatus, type Activity } from './status.ts'
import { trainingCounts } from './training.ts'

// The Needs-attention alert rules of the Dashboard (task D09.2, decision CW-ADR-039, the answer to CQ-31 /
// open question 4). Pure: no database, no clock. Each rule reads a few plain facts about one client and
// the gym's threshold for it. Days are "YYYY-MM-DD" in the client's time zone, and today never counts
// against the client (CW-ADR-029, common rule 2).

/** The rules, most urgent first. The codes are the ones `coach.alert_settings.rule` already allows. */
export const ALERT_KEYS = [
  'missed_workouts_in_row',
  'training_due',
  'no_food_logged',
  'training_under_50',
  'nutrition_under_50',
  'protein_under_target',
  'no_weigh_in',
  'plan_ends_soon',
] as const
export type AlertKey = (typeof ALERT_KEYS)[number]

/**
 * The default number of each rule (CW-ADR-039), used when the gym has no row in coach.alert_settings:
 *  - missed_workouts_in_row: that many of the latest past workouts in a row are missed or unmarked;
 *  - training_due:           at least that many past workouts are unmarked;
 *  - no_food_logged:         that many full days in a row with no meal logged;
 *  - training_under_50:      training % of the last 7 days is below that;
 *  - nutrition_under_50:     nutrition % of the last 7 days is below that;
 *  - protein_under_target:   protein under 85 % of target on at least that many of the last 7 full days;
 *  - no_weigh_in:            at least that many days since the last weigh-in;
 *  - plan_ends_soon:         the current plan ends within that many days and no next plan is set.
 */
export const DEFAULT_THRESHOLDS: Readonly<Record<AlertKey, number>> = {
  missed_workouts_in_row: 2,
  training_due: 1,
  no_food_logged: 2,
  training_under_50: 50,
  nutrition_under_50: 50,
  protein_under_target: 5,
  no_weigh_in: 7,
  plan_ends_soon: 7,
}

/** The window of the percentage and protein rules. */
export const ALERT_WINDOW_DAYS = 7
/** A percentage rule judges a window only when it holds at least this many workouts or days. */
export const MIN_COUNTED = 2
/** How far back the "in a row" rules look (the facts loaded for them). */
export const LOOKBACK_DAYS = 30

export type AlertSetting = { threshold: number; enabled: boolean }
export type AlertSettings = Record<AlertKey, AlertSetting>

/** The gym's settings: its own rows from coach.alert_settings over the defaults. */
export function alertSettings(rows: ReadonlyArray<{ rule: string; threshold: number | null; enabled: boolean }>): AlertSettings {
  const out = Object.fromEntries(ALERT_KEYS.map((k) => [k, { threshold: DEFAULT_THRESHOLDS[k], enabled: true }])) as AlertSettings
  for (const r of rows) {
    if (!(ALERT_KEYS as readonly string[]).includes(r.rule)) continue
    const key = r.rule as AlertKey
    out[key] = { threshold: r.threshold ?? DEFAULT_THRESHOLDS[key], enabled: r.enabled }
  }
  return out
}

export type AlertFacts = {
  asOf: Day
  joinedOn: Day
  trainingOn: boolean
  nutritionOn: boolean
  /** The client's workouts of at least the last LOOKBACK_DAYS days up to today (any status). */
  workouts: readonly Activity[]
  /** The day of the client's first workout ever, or null. */
  firstWorkout: Day | null
  /** Past workouts not marked done or missed (CW-ADR-029, "due"), over all time. */
  dueCount: number
  /** What the client logged per day, at least the last LOOKBACK_DAYS days. */
  nutritionDays: readonly NutritionDay[]
  targets: readonly Target[]
  /** The day of the latest weigh-in on or before today, or null when there is none. */
  lastWeighIn: Day | null
  /** The last day of the plan that covers today, or null when no plan covers today. */
  planEnd: Day | null
  /** True when another plan starts after `planEnd`. */
  nextPlan: boolean
  /**
   * The Dashboard's date range (CW-ADR-054). When set, every rule is judged inside this range instead of its
   * usual window: the workouts, days and weigh-ins before `start` are left out, and a plan counts when its last
   * day falls inside the range. `asOf` is then the day after the range ends for a range in the past (so its
   * last day counts), and `workouts` and `nutritionDays` must reach back to `start`.
   */
  period?: PeriodRange
}

/**
 * One alert. `value` is the number behind it, for the tag text: the workouts in a row, the unmarked
 * workouts, the days without food, the percentage, the protein days, the days since the last weigh-in (null
 * when the client never weighed in) or the days until the plan ends. `day` is the plan's last day.
 */
export type Alert = { key: AlertKey; value: number | null; day: Day | null }

/** How many of the latest past workouts in a row are missed or unmarked. Today is not looked at. */
function missedInRow(workouts: readonly Activity[], asOf: Day, from: Day | null): number {
  const past = workouts
    .filter((a) => a.type === 'workout' && a.day < asOf && (from === null || a.day >= from))
    .sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : (b.position ?? 0) - (a.position ?? 0)))
  let run = 0
  for (const a of past) {
    if (effectiveStatus(a, asOf) === 'done') break
    run += 1
  }
  return run
}

/** Full days in a row, ending yesterday, with no meal logged; never before the client joined. */
function daysWithoutFood(logs: readonly NutritionDay[], asOf: Day, joinedOn: Day, maxRun = LOOKBACK_DAYS): number {
  const logged = new Set(logs.filter((l) => l.meals > 0).map((l) => l.day))
  let run = 0
  for (let day = addDays(asOf, -1); day >= joinedOn && run < maxRun; day = addDays(day, -1)) {
    if (logged.has(day)) break
    run += 1
  }
  return run
}

/** Of the last 7 full days, the days with a meal logged and protein under 85 % of the target that day. */
function proteinShortDays(logs: readonly NutritionDay[], targets: readonly Target[], asOf: Day, joinedOn: Day, window = ALERT_WINDOW_DAYS): number {
  const byDay = new Map(logs.map((l) => [l.day, l]))
  let short = 0
  for (let i = 1; i <= window; i += 1) {
    const day = addDays(asOf, -i)
    if (day < joinedOn) break
    const log = byDay.get(day)
    const target = targetFor(targets, 'protein', day)
    // a day with nothing logged is the "no food logged" rule, not this one
    if (!log || log.meals < 1 || target === null) continue
    if (log.proteinG * 100 < PROTEIN_MIN_PERCENT * target) short += 1
  }
  return short
}

/** The alerts of one client, most urgent first. A switched-off rule or coaching service never fires. */
export function alertsOf(f: AlertFacts, settings: AlertSettings): Alert[] {
  const out: Alert[] = []
  const on = (key: AlertKey) => settings[key].enabled
  const limit = (key: AlertKey) => settings[key].threshold
  // In a Dashboard period the rules look at that period only (CW-ADR-054); `days` is the full days of it before today.
  const p = f.period
  const days = p ? Math.max(0, dayDiff(f.asOf, p.start)) : 0
  const windowDays = p ? days + 1 : ALERT_WINDOW_DAYS
  const first = p ? (p.start > f.joinedOn ? p.start : f.joinedOn) : f.joinedOn

  if (f.trainingOn) {
    const run = missedInRow(f.workouts, f.asOf, p?.start ?? null)
    if (on('missed_workouts_in_row') && run >= limit('missed_workouts_in_row')) out.push({ key: 'missed_workouts_in_row', value: run, day: null })
    const due = p ? f.workouts.filter((a) => a.type === 'workout' && a.day >= p.start && effectiveStatus(a, f.asOf) === 'due').length : f.dueCount
    if (on('training_due') && due >= limit('training_due')) out.push({ key: 'training_due', value: due, day: null })
  }

  let noFood = false
  if (f.nutritionOn && on('no_food_logged')) {
    const run = daysWithoutFood(f.nutritionDays, f.asOf, first, p ? days : LOOKBACK_DAYS)
    noFood = run >= limit('no_food_logged')
    if (noFood) out.push({ key: 'no_food_logged', value: run, day: null })
  }

  if (f.trainingOn && on('training_under_50')) {
    const c = trainingCounts(f.workouts, f.asOf, windowDays, f.joinedOn, f.firstWorkout)
    const pct = c && c.counted >= MIN_COUNTED ? percent(c.done, c.counted) : null
    if (pct !== null && pct < limit('training_under_50')) out.push({ key: 'training_under_50', value: pct, day: null })
  }

  // Decided 1 Dec 2026 (CW-ADR-039, C2): when "No food logged" fires, the low nutrition % is the same problem
  // told twice, so only "No food logged" is shown. (The protein rule already skips days with nothing logged.)
  if (f.nutritionOn && on('nutrition_under_50') && !noFood) {
    const c = nutritionCounts(f.nutritionDays, f.targets, f.asOf, windowDays, f.joinedOn)
    const pct = c.counted >= MIN_COUNTED ? percent(c.onTrack, c.counted) : null
    if (pct !== null && pct < limit('nutrition_under_50')) out.push({ key: 'nutrition_under_50', value: pct, day: null })
  }

  if (f.nutritionOn && on('protein_under_target')) {
    // a period shorter than the rule's 7 days asks for the same share of its days, never more days than it has
    const short = proteinShortDays(f.nutritionDays, f.targets, f.asOf, f.joinedOn, p ? days : ALERT_WINDOW_DAYS)
    const needed = p ? Math.min(limit('protein_under_target'), days) : limit('protein_under_target')
    if (p ? days > 0 && short >= Math.max(needed, 1) : short >= needed) out.push({ key: 'protein_under_target', value: short, day: null })
  }

  // Weight is not a coaching service of its own, so this rule follows only its own switch. A client who
  // never weighed in is flagged once they have been with the gym for the threshold's number of days.
  if (on('no_weigh_in')) {
    const since = dayDiff(f.asOf, f.lastWeighIn ?? f.joinedOn)
    // in a period: no weigh-in inside it (a single day is too short to expect one, so Today never flags this)
    const flagged = p ? days > 0 && (f.lastWeighIn === null || f.lastWeighIn < p.start) && since >= Math.min(limit('no_weigh_in'), days) : since >= limit('no_weigh_in')
    if (flagged) out.push({ key: 'no_weigh_in', value: f.lastWeighIn ? since : null, day: null })
  }

  if (on('plan_ends_soon') && f.planEnd !== null && !f.nextPlan) {
    const left = dayDiff(f.planEnd, f.asOf)
    // in a range: the plan's last day falls inside it (it may already be over when the range is in the past)
    if (p ? f.planEnd >= p.start && f.planEnd <= p.end : left >= 0 && left <= limit('plan_ends_soon')) out.push({ key: 'plan_ends_soon', value: left, day: f.planEnd })
  }

  return out
}

/** Where a client stands in the "most urgent" order: the rank of their most urgent alert (smaller first). */
export function alertRank(alerts: readonly Alert[]): number {
  const ranks = alerts.map((a) => ALERT_KEYS.indexOf(a.key))
  return ranks.length === 0 ? ALERT_KEYS.length : Math.min(...ranks)
}
