import type { ClientListItem, ClientListRow } from '@/lib/api'
import { addDays } from './alerts'

/** Rows shown first in Needs attention, and added by each "Show more". */
export const NEEDS_PAGE_SIZE = 6
/** Rows loaded at a time in "Touchpoints for this week" (enough to fill its scrolling list). */
export const TOUCHPOINT_PAGE_SIZE = 10

/** The dashboard lists only active clients; an invited one (no client row yet) is never in them. */
export const isActiveClient = (row: ClientListRow): row is ClientListItem => row.userId !== null

/** A range of days, "YYYY-MM-DD" in the gym's time zone, both included (CW-ADR-054). */
export type DateRange = { from: string; to: string }
/** The longest range the API reads in one request. */
export const MAX_RANGE_DAYS = 366

/** Which clients the lists show (the "Showing" coach switcher) and over which dates. */
export type DashboardScope = { coaches: string[]; range: DateRange }

/** The gym week that holds `today`; the Dashboard opens on it. `weekResetDay`: 0 = Sunday. */
export function currentWeek(today: string, weekResetDay: number): DateRange {
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay()
  const from = addDays(today, -((weekday - weekResetDay + 7) % 7))
  return { from, to: addDays(from, 6) }
}

/** What the cards call the chosen dates. */
export const rangeWords = (range: DateRange, week: DateRange): string =>
  range.from === week.from && range.to === week.to ? 'this week' : 'in these dates'

/**
 * The range after one end was changed: never backwards (the other end follows) and never longer than the API reads
 * (the other end is pulled in). An empty or half-typed date changes nothing.
 */
export function fitRange(current: DateRange, end: 'from' | 'to', value: string): DateRange {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return current
  const next = { ...current, [end]: value }
  if (next.from > next.to) return { from: value, to: value }
  if (
    Date.parse(`${next.to}T00:00:00Z`) - Date.parse(`${next.from}T00:00:00Z`) >=
    (MAX_RANGE_DAYS - 1) * 86_400_000
  ) {
    return end === 'from'
      ? { from: value, to: addDays(value, MAX_RANGE_DAYS - 1) }
      : { from: addDays(value, -(MAX_RANGE_DAYS - 1)), to: value }
  }
  return next
}

/** "Coach Neha · Fat loss", as under each name in the design. */
export function clientSubline(client: ClientListItem): string {
  const coach = client.coach ? (client.coach.displayName ?? client.coach.email).trim().split(/\s+/)[0] : null
  return [coach ? `Coach ${coach}` : null, client.goal].filter(Boolean).join(' · ')
}
