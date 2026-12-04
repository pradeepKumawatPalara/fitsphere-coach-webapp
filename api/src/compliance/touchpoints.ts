import { toDay, weekStart, type Day } from './dates.ts'

/** One coach action on a client's calendar, as written to coach.audit_log. */
export type TouchEvent = { actorId: string; clientId: string; at: Date | string; action?: string }

export const TOUCHPOINT_WINDOW_MINUTES = 10

/** The audit action names that are touchpoints: calendar, lifestyle, comment and reaction actions. */
export const isTouchpointAction = (action: string): boolean => /^(calendar|lifestyle|comment|reaction)\./.test(action)

/**
 * Touchpoints this week (CW-ADR-029, section 4). The week starts on `weekResetDay` (0 = Sunday) in `timeZone`.
 * The first action by a coach on a client opens a 10-minute window; every further action by that coach on
 * that client inside it is part of the same touchpoint, and the next one after it closes starts a new one.
 * Different coaches, and different clients, are counted separately. `met` is null when the goal is 0.
 */
export function touchpoints(
  events: readonly TouchEvent[],
  asOf: Day,
  weekResetDay: number,
  goal: number,
  timeZone: string,
): { thisWeek: number; goal: number; met: boolean | null } {
  const count = touchpointsBetween(events, weekStart(asOf, weekResetDay), asOf, timeZone)
  const met = goal === 0 ? null : count >= goal
  return { thisWeek: count, goal, met }
}

/**
 * The same count over any days, `start` to `end` both included, as the Dashboard's date range needs it (CW-ADR-054):
 * the 10-minute window groups actions the same way; only the days that count differ.
 */
export function touchpointsBetween(events: readonly TouchEvent[], start: Day, end: Day, timeZone: string): number {
  const groups = new Map<string, number[]>()
  for (const e of events) {
    const day = toDay(e.at, timeZone)
    if (day < start || day > end) continue
    const key = `${e.actorId}\u0000${e.clientId}`
    groups.set(key, [...(groups.get(key) ?? []), new Date(e.at).getTime()])
  }

  const windowMs = TOUCHPOINT_WINDOW_MINUTES * 60_000
  let count = 0
  for (const times of groups.values()) {
    times.sort((a, b) => a - b)
    let opened = Number.NEGATIVE_INFINITY
    for (const t of times) {
      if (t - opened >= windowMs) {
        count += 1
        opened = t
      }
    }
  }
  return count
}
