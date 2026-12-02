import type { ClientListItem, ClientListRow } from '@/lib/api'

/** Rows shown first in Needs attention, and added by each "Show more". */
export const NEEDS_PAGE_SIZE = 6
/** Rows loaded at a time in "No touchpoint yet this week" (enough to fill its scrolling list). */
export const TOUCHPOINT_PAGE_SIZE = 10

/** The dashboard lists only active clients; an invited one (no client row yet) is never in them. */
export const isActiveClient = (row: ClientListRow): row is ClientListItem => row.userId !== null

/** Which clients the lists show: the "Showing" coach switcher and the search box. */
export type DashboardScope = { search: string; coaches: string[] }

/** "Coach Neha · Fat loss", as under each name in the design. */
export function clientSubline(client: ClientListItem): string {
  const coach = client.coach ? (client.coach.displayName ?? client.coach.email).trim().split(/\s+/)[0] : null
  return [coach ? `Coach ${coach}` : null, client.goal].filter(Boolean).join(' · ')
}
