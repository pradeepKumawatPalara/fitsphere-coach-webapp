import { dayIn } from './alerts'

// "Last contact" on the touchpoints card (D09.3, spec 5.4). The time comes from the Clients list (`lastContactAt`:
// the latest touchpoint action by any coach of the gym, CW-ADR-029); days are counted on the gym's calendar.

const MS = 86_400_000

/** "Last contact today", "… yesterday", "… 9 days ago", or "No contact yet". */
export function lastContactText(at: string | null | undefined, now: Date, timeZone: string): string {
  if (!at) return 'No contact yet'
  const days = Math.round((Date.parse(`${dayIn(now, timeZone)}T00:00:00Z`) - Date.parse(`${dayIn(new Date(at), timeZone)}T00:00:00Z`)) / MS)
  if (days <= 0) return 'Last contact today'
  if (days === 1) return 'Last contact yesterday'
  return `Last contact ${days} days ago`
}
