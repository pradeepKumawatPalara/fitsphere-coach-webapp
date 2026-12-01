import { eachDay, percent, windowStart, type Day } from './dates.ts'

/** What a client logged on one day, already added up (meals counted, kcal and protein summed). */
export type NutritionDay = { day: Day; meals: number; kcal: number; proteinG: number }

/** One target setting. The latest one set on or before a day is the one that applies to that day. */
export type Target = { kind: 'calories' | 'protein'; setOn: Day; value: number }

export const CALORIE_BAND_PERCENT = 15 // within +-15 % of the calorie target
export const PROTEIN_MIN_PERCENT = 85 // at least 85 % of the protein target (proposal in CW-ADR-029, section 2)

/** The target of a kind that applies on a day: the latest one set on or before it, or null. */
export function targetFor(targets: readonly Target[], kind: Target['kind'], day: Day): number | null {
  let best: Target | null = null
  for (const t of targets) {
    if (t.kind !== kind || t.setOn > day || t.value <= 0) continue
    if (best === null || t.setOn >= best.setOn) best = t
  }
  return best ? best.value : null
}

/**
 * A day is on track when a meal was logged and: calories are within +-15 % of the calorie target (skipped
 * with no target), and protein reaches 85 % of the protein target (skipped with no target; no upper limit).
 * Comparisons are done on whole numbers of percent, so the band edges count as on track.
 */
export function dayOnTrack(log: NutritionDay | undefined, targets: readonly Target[], day: Day): boolean {
  if (!log || log.meals < 1) return false
  const kcal = targetFor(targets, 'calories', day)
  if (kcal !== null && Math.abs(log.kcal - kcal) * 100 > CALORIE_BAND_PERCENT * kcal) return false
  const protein = targetFor(targets, 'protein', day)
  if (protein !== null && log.proteinG * 100 < PROTEIN_MIN_PERCENT * protein) return false
  return true
}

/**
 * Nutrition % for the `days` days ending on `asOf`: on-track days / counted days. Counted days are every
 * day of the window before today, plus today when it is already on track. Null when nothing is counted.
 */
export function nutritionPercent(logs: readonly NutritionDay[], targets: readonly Target[], asOf: Day, days: number, joinedOn: Day): number | null {
  const { onTrack, counted } = nutritionCounts(logs, targets, asOf, days, joinedOn)
  return percent(onTrack, counted)
}

/** The two numbers behind nutritionPercent: on-track days and counted days in the window. */
export function nutritionCounts(logs: readonly NutritionDay[], targets: readonly Target[], asOf: Day, days: number, joinedOn: Day): { onTrack: number; counted: number } {
  const byDay = new Map(logs.map((l) => [l.day, l]))
  let counted = 0
  let onTrack = 0
  for (const day of eachDay(windowStart(asOf, days, joinedOn), asOf)) {
    const ok = dayOnTrack(byDay.get(day), targets, day)
    if (day === asOf && !ok) continue // today is never counted against the client
    counted += 1
    if (ok) onTrack += 1
  }
  return { onTrack, counted }
}
